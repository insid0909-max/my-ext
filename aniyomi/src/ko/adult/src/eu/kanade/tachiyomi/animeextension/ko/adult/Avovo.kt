package eu.kanade.tachiyomi.animeextension.ko.adult

import android.app.Application
import android.content.SharedPreferences
import android.util.Base64
import android.widget.Toast
import androidx.preference.EditTextPreference
import androidx.preference.ListPreference
import androidx.preference.PreferenceScreen
import eu.kanade.tachiyomi.animesource.ConfigurableAnimeSource
import eu.kanade.tachiyomi.animesource.model.AnimeFilter
import eu.kanade.tachiyomi.animesource.model.AnimeFilterList
import eu.kanade.tachiyomi.animesource.model.AnimeUpdateStrategy
import eu.kanade.tachiyomi.animesource.model.AnimesPage
import eu.kanade.tachiyomi.animesource.model.SAnime
import eu.kanade.tachiyomi.animesource.model.SEpisode
import eu.kanade.tachiyomi.animesource.model.Track
import eu.kanade.tachiyomi.animesource.model.Video
import eu.kanade.tachiyomi.animesource.online.AnimeHttpSource
import eu.kanade.tachiyomi.network.GET
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Headers
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import rx.Observable
import java.net.URLDecoder
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * 아보보 (2026-11-29, 망가요미판 my-ext anime/avovo.js 0.1.3 과 같은 규칙).
 * 게시판 /v/{게시판}/?sort=&page=N&q= · 전체 검색 /search/posts/?q=&group=v · 작품 /v/게시판/번호/
 * 재생: 작품 화면 x-data 의 플레이어 주소(v.php) → 플레이어 화면 <video data-src> mp4 (Referer = 플레이어 서버)
 * 자막: 플레이어 CAP_SID → caption.php 조각(AES-GCM)을 풀어 WEBVTT → 앱 안 주소(LocalProxy.file)로 붙임
 * 내취향 검색: /search/autocomplete/ 로 이름 → 번호, /search/results/ (HX-Request)
 * 2026-12-09 (망가요미 0.1.5 와 같이): 분류 "LTX"(LTX 장르, /search/results/?genres=) · 랭킹(현재 /rank/ · 기록 /rank/archive/ · 명예의 전당)
 */
class Avovo : AnimeHttpSource(), ConfigurableAnimeSource {

    override val name = "아보보"
    override val lang = "ko"
    override val supportsLatest = true

    private fun prefs(): SharedPreferences? = runCatching {
        val app = Class.forName("android.app.ActivityThread")
            .getMethod("currentApplication")
            .invoke(null) as? Application
        app?.getSharedPreferences("source_$id", 0)
    }.getOrNull()

    private fun pref(k: String, d: String = "") = runCatching { prefs()?.getString(k, d) }.getOrNull() ?: d

    private fun hostOf(u: String) = u.trim().replace(Regex("^https?://", RegexOption.IGNORE_CASE), "")
        .replace(Regex("[/?#].*$"), "").removePrefix("www.").lowercase()

    private fun hostNum(h: String): Int {
        val m = HOST_REGEX.matchEntire(hostOf(h)) ?: return -1
        return m.groupValues[1].toIntOrNull() ?: m.groupValues[2].toIntOrNull() ?: 0
    }

    // 지금 쓸 주소: 직접 넣은 주소 > 자동으로 찾은 주소 > 기본 주소
    override val baseUrl: String
        get() {
            val d = hostOf(pref(PREF_DOMAIN))
            if (HOST_REGEX.matches(d)) return "https://$d"
            val a = hostOf(pref(PREF_AUTO_DOMAIN))
            return if (HOST_REGEX.matches(a)) "https://$a" else DEFAULT_BASE_URL
        }

    override val client: OkHttpClient = network.client.newBuilder()
        .apply { interceptors().add(0, FriendlyNet) }
        .addInterceptor { chain -> domainIntercept(chain) }
        .build()

    // 주소 확인용 (위 주소 찾기 인터셉터를 거치지 않음)
    private val quick: OkHttpClient by lazy {
        network.client.newBuilder().connectTimeout(4, TimeUnit.SECONDS).callTimeout(8, TimeUnit.SECONDS).build()
    }

    // 사이트 요청이 연결 실패·5xx·접근 차단(451)이면 새 주소를 찾아 한 번 더 (곁가지 확인은 이때만)
    private fun domainIntercept(chain: okhttp3.Interceptor.Chain): Response {
        val req = chain.request()
        val host = req.url.host
        val ours = pref(PREF_FOLLOW, "true") != "false" && HOST_REGEX.matches(host) && host == hostOf(baseUrl)
        fun retry(): Response? = discover(host)?.let { found -> chain.proceed(req.newBuilder().url(req.url.newBuilder().host(found).build()).build()) }
        val res = try {
            chain.proceed(req)
        } catch (e: java.io.IOException) {
            if (!ours) throw e
            return retry() ?: throw e
        }
        if (ours && (res.code >= 500 || res.code == 451)) {
            val again = retry()
            if (again != null) {
                res.close()
                return again
            }
        }
        return res
    }

    @Volatile private var lastDiscover = 0L

    /** 새 주소 찾기 (1분에 한 번): ① 저장소 주소 목록(domains.json) ② 지금 주소가 넘겨 주는 주소(301·302) — 진짜 사이트일 때만 */
    @Synchronized
    private fun discover(cur: String): String? {
        val now = System.currentTimeMillis()
        if (now - lastDiscover < 60_000L) return null
        lastDiscover = now
        val listed = runCatching {
            quick.newCall(GET(DOMAINS_URL)).execute().use { r ->
                hostOf(JSONObject(r.body.string()).optJSONObject("domains")?.optJSONObject(KEY)?.optString("baseUrl").orEmpty())
            }
        }.getOrDefault("")
        if (listed.isNotEmpty() && listed != cur && HOST_REGEX.matches(listed) && isSite("https://$listed")) {
            adopt("https://$listed")
            note("접속 안 돼 주소 목록 $listed 로 바꿈")
            return listed
        }
        val to = runCatching {
            quick.newBuilder().followRedirects(false).followSslRedirects(false).build()
                .newCall(GET("https://$cur/", h())).execute().use { r -> if (r.code in 300..399) hostOf(r.header("Location").orEmpty()) else "" }
        }.getOrDefault("")
        if (to.isNotEmpty() && to != cur && HOST_REGEX.matches(to) && isSite("https://$to")) {
            adopt("https://$to")
            note("넘김 → $to 로 바꿈")
            return to
        }
        note("접속 안 됨 · 새 주소를 못 찾음")
        return null
    }

    override fun headersBuilder(): Headers.Builder = super.headersBuilder()
        .set("Referer", "$baseUrl/")
        .set("Accept-Language", "ko-KR,ko;q=0.9")

    private fun h(): Headers = headersBuilder().build()

    // ================= 주소 따라가기 (목록 첫 쪽 때 뒤에서) =================
    private fun note(msg: String) {
        val fmt = SimpleDateFormat("MM.dd HH:mm", Locale.KOREA).apply { timeZone = KST }
        prefs()?.edit()?.putString(PREF_NOTE, "${fmt.format(java.util.Date())} $msg")?.apply()
    }

    private fun isSite(origin: String): Boolean = runCatching {
        quick.newCall(GET("$origin/v/javremove/", h())).execute().use { r ->
            r.code == 200 && SITE_MARK.containsMatchIn(r.body.string())
        }
    }.getOrDefault(false)

    private fun adopt(origin: String) {
        val e = prefs()?.edit() ?: return
        e.putString(PREF_AUTO_DOMAIN, origin)
        if (hostOf(pref(PREF_DOMAIN)).isNotEmpty()) e.putString(PREF_DOMAIN, origin)
        e.apply()
    }

    @Volatile private var following = false

    private fun followLater() {
        if (pref(PREF_FOLLOW, "true") == "false" || following) return
        val now = System.currentTimeMillis()
        val listed = now - (pref(PREF_LISTED_AT, "0").toLongOrNull() ?: 0L) >= 6 * 3600_000L
        if (!listed) return
        following = true
        Thread {
            try {
                val site = baseUrl
                val cur = hostOf(site)
                // ② 6시간에 한 번: 저장소 주소 목록(domains.json)에 더 새 주소가 있고 진짜 사이트면 그 주소로
                if (listed) {
                    prefs()?.edit()?.putString(PREF_LISTED_AT, now.toString())?.apply()
                    val host = runCatching {
                        quick.newCall(GET(DOMAINS_URL)).execute().use { r ->
                            hostOf(JSONObject(r.body.string()).optJSONObject("domains")?.optJSONObject(KEY)?.optString("baseUrl").orEmpty())
                        }
                    }.getOrDefault("")
                    when {
                        host.isEmpty() -> note("목록 못 받음")
                        !HOST_REGEX.matches(host) || host == cur || hostNum(host) < hostNum(cur) -> note("같음 ($cur)")
                        isSite("https://$host") -> {
                            adopt("https://$host")
                            note("새 주소 $host 로 바꿈")
                        }
                        else -> note("$host 가 아직 안 열려 그대로")
                    }
                }
            } catch (e: Throwable) {
                // 다음 기회에
            } finally {
                following = false
            }
        }.start()
    }

    // ================= 목록 =================
    private fun ruleSizes() = intArrayOf(CATS.size, ORDERS.size, RANKS.size)

    // 0.1.4 까지 저장한 규칙(분류·정렬 두 칸)은 랭킹 끔으로 읽음
    private fun readRule(popular: Boolean): IntArray? = TabRule.read(prefs(), popular, ruleSizes())
        ?: TabRule.read(prefs(), popular, intArrayOf(CATS.size, ORDERS.size))?.let { it + 0 }

    // 랭킹 게시판: 전체·LTX 는 모든 게시판
    private fun rankBoard(cat: Int) = CATS.getOrNull(cat)?.second.orEmpty().takeIf { it != "ltx" }.orEmpty()

    private fun ltxId() = pref(PREF_LTX_ID, LTX_GENRE).ifEmpty { LTX_GENRE }

    private fun resultsHeaders() = headersBuilder().set("Referer", "$baseUrl/search/preference/").set("HX-Request", "true").build()

    /** 목록 요청: 랭킹(검색어 없을 때) · LTX(검색어 없을 때) · 게시판 · 전체 검색. 기록 몇 번째 전은 _back, 명예의 전당 묶음은 _sec (사이트는 무시) */
    private fun listRequest(idx: IntArray, query: String, page: Int, back: Int): Request {
        val q = query.trim()
        val rank = RANKS.getOrNull(idx.getOrElse(2) { 0 })?.second.orEmpty()
        if (q.isEmpty() && rank.isNotEmpty()) {
            val kind = rank.substringBefore(":")
            val arg = rank.substringAfter(":")
            val p = if (page > 1) "&page=$page" else ""
            val url = when (kind) {
                "now" -> "$baseUrl/rank/?period=$arg" + rankBoard(idx[0]).let { if (it.isNotEmpty()) "&board=$it" else "" } + p
                "arc" -> "$baseUrl/rank/archive/?period=$arg&_back=$back$p"
                else -> "$baseUrl/rank/hall_of_fame/?_sec=${enc(arg)}$p"
            }
            return GET(url, h())
        }
        if (q.isEmpty() && CATS.getOrNull(idx[0])?.second == "ltx") {
            val pr = mutableListOf("genres=${ltxId()}")
            val sort = PREF_SORT[ORDERS.getOrNull(idx[1])?.second ?: "date"] ?: "latest"
            if (sort != "latest") pr.add("sort=$sort")
            if (page > 1) pr.add("page=$page")
            return GET("$baseUrl/search/results/?${pr.joinToString("&")}", resultsHeaders())
        }
        return GET(listUrl(idx[0], idx[1], q, page), h())
    }

    private fun listUrl(cat: Int, order: Int, query: String, page: Int): String {
        val slug = CATS.getOrNull(cat)?.second.orEmpty().takeIf { it != "ltx" }.orEmpty()
        val sort = ORDERS.getOrNull(order)?.second ?: "date"
        val q = query.trim()
        val p = if (page > 1) "&page=$page" else ""
        return if (q.isNotEmpty() && slug.isEmpty()) {
            "$baseUrl/search/posts/?q=${enc(q)}&group=v$p"
        } else {
            "$baseUrl/v/${slug.ifEmpty { "javremove" }}/?sort=$sort" + (if (q.isNotEmpty()) "&q=${enc(q)}" else "") + p
        }
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    override fun popularAnimeRequest(page: Int): Request {
        if (page == 1) followLater()
        return listRequest(readRule(true) ?: DEFAULT_POPULAR, "", page, 0)
    }

    override fun popularAnimeParse(response: Response): AnimesPage = parseList(response)

    override fun latestUpdatesRequest(page: Int): Request {
        if (page == 1) followLater()
        return listRequest(readRule(false) ?: DEFAULT_LATEST, "", page, 0)
    }

    override fun latestUpdatesParse(response: Response): AnimesPage = parseList(response)

    private fun bodyOf(response: Response): String {
        if (response.code >= 400) {
            response.close()
            throw Exception("아보보 접속 실패 [HTTP ${response.code} · ${hostOf(baseUrl)}] · 설정에서 새 주소를 넣거나 검색창에 새 주소를 붙여 넣어 주세요")
        }
        return response.body.string()
    }

    private fun cards(html: String, preferSmall: Boolean, ranked: Boolean = false): List<SAnime> {
        val doc = Jsoup.parse(html, baseUrl)
        val seen = HashSet<String>()
        return doc.select("a[href]").mapNotNull { a ->
            val link = CARD_LINK.find(a.attr("href"))?.groupValues?.get(1) ?: return@mapNotNull null
            if (!seen.add(link)) return@mapNotNull null
            val t = (if (preferSmall) a.select("div").firstOrNull { it.className().startsWith("text-xs truncate") } else null)
                ?: a.selectFirst("div[class^=font-medium], div[class^=font-semibold]")
            var title = t?.text()?.trim().orEmpty()
            if (title.isEmpty()) return@mapNotNull null
            if (ranked) {
                a.select("span").firstOrNull { it.className().startsWith("absolute top-") && RANK_NO.matches(it.text().trim()) }?.text()?.trim()?.let { title = "${it}위 · $title" }
            }
            val img = a.select("img[src]").map { it.attr("src") }.firstOrNull { it.startsWith("http") }
            SAnime.create().apply {
                url = link
                this.title = title
                thumbnail_url = img
            }
        }
    }

    private fun hasNext(html: String, page: Int) = Regex("""[?&;]page=${page + 1}(?!\d)""").containsMatchIn(html)

    private fun parseList(response: Response): AnimesPage {
        val url = response.request.url
        val page = url.queryParameter("page")?.toIntOrNull() ?: 1
        val path = url.encodedPath
        if (path.startsWith("/rank/")) {
            if (page > 1) {
                response.close()
                return AnimesPage(emptyList(), false)
            }
            var html = bodyOf(response)
            if (path.startsWith("/rank/archive/")) {
                val back = url.queryParameter("_back")?.toIntOrNull() ?: 0
                if (back > 0) {
                    // 기록이 있는 날·주·달 목록(최근 것부터)에서 back 번째 전
                    val keys = ARCHIVE_KEY.findAll(html).map { it.groupValues[1] to it.groupValues[2] }.distinctBy { it.second }
                        .sortedByDescending { it.second }.toList()
                    if (back >= keys.size) throw Exception("랭킹 기록이 ${keys.size}개뿐이에요 (${maxOf(keys.size - 1, 0)}개 전까지)")
                    val period = url.queryParameter("period").orEmpty()
                    html = client.newCall(GET("$baseUrl/rank/archive/?period=$period&${keys[back].first}=${keys[back].second}", h())).execute().use { bodyOf(it) }
                }
            } else if (path.startsWith("/rank/hall_of_fame/")) {
                val sec = url.queryParameter("_sec").orEmpty()
                html = html.split(H2_OPEN).drop(1).firstOrNull { part ->
                    Jsoup.parse(part.substringBefore("</h2>")).text().contains(sec)
                } ?: throw Exception("명예의 전당에서 \"$sec\" 묶음을 못 찾았어요")
            }
            return AnimesPage(cards(html, true, ranked = true), false)
        }
        val html = bodyOf(response)
        if (path.startsWith("/search/results/")) {
            var list = cards(html, true)
            var body = html
            // LTX 장르 번호가 바뀌었으면 이름 "LTX" 로 다시 찾아 한 번 더
            if (list.isEmpty() && page == 1 && url.queryParameter("genres") == ltxId()) {
                val id = runCatching { prefIds("genre", "LTX").firstOrNull() }.getOrNull()
                if (id != null && id != ltxId()) {
                    prefs()?.edit()?.putString(PREF_LTX_ID, id)?.apply()
                    val again = url.newBuilder().setQueryParameter("genres", id).build()
                    body = client.newCall(GET(again, resultsHeaders())).execute().use { r ->
                        if (r.code != 200) throw Exception("LTX 목록 실패 [HTTP ${r.code}]")
                        r.body.string()
                    }
                    list = cards(body, true)
                }
            }
            return AnimesPage(list, list.isNotEmpty() && hasNext(body, page))
        }
        val list = cards(html, false)
        return AnimesPage(list, list.isNotEmpty() && hasNext(html, page))
    }

    // ================= 검색 (주소 붙여 넣기 · 내취향 · 게시판/전체 검색) =================
    private fun idxOf(filters: AnimeFilterList) = intArrayOf(
        filters.filterIsInstance<CatFilter>().firstOrNull()?.state ?: 0,
        filters.filterIsInstance<OrderFilter>().firstOrNull()?.state ?: 0,
        filters.filterIsInstance<RankFilter>().firstOrNull()?.state ?: 0,
    )

    override fun fetchSearchAnime(page: Int, query: String, filters: AnimeFilterList): Observable<AnimesPage> {
        val q = query.trim()
        val paste = PASTE_REGEX.matchEntire(q)
        val actor = filters.filterIsInstance<ActorFilter>().firstOrNull()?.state?.trim().orEmpty()
        val genre = filters.filterIsInstance<GenreFilter>().firstOrNull()?.state?.trim().orEmpty()
        val studio = filters.filterIsInstance<StudioFilter>().firstOrNull()?.state?.trim().orEmpty()
        if (paste == null && actor.isEmpty() && genre.isEmpty() && studio.isEmpty()) {
            if (q.isEmpty() || page > 1) return super.fetchSearchAnime(page, query, filters)
            return super.fetchSearchAnime(page, query, filters).map { r -> if (r.animes.isNotEmpty()) r else respell(q, filters) ?: r }
        }
        return Observable.fromCallable {
            if (paste != null) {
                val origin = "https://" + paste.groupValues[1].lowercase()
                if (origin != baseUrl) {
                    if (!isSite(origin)) throw Exception("새 주소에서 작품 목록을 확인하지 못했습니다.")
                    prefs()?.edit()?.putString(PREF_DOMAIN, origin)?.putString(PREF_AUTO_DOMAIN, origin)?.apply()
                }
                val path = paste.groupValues[2]
                when {
                    WORK_PATH.containsMatchIn(path) -> {
                        if (page > 1) return@fromCallable AnimesPage(emptyList(), false)
                        val link = WORK_PATH.find(path)!!.value
                        val d = client.newCall(GET(baseUrl + link, h())).execute().use { animeDetailsParse(it) }
                        AnimesPage(listOf(d.apply { url = link }), false)
                    }
                    page > 1 -> AnimesPage(emptyList(), false)
                    else -> client.newCall(popularAnimeRequest(1)).execute().use { popularAnimeParse(it) }
                }
            } else {
                prefSearch(actor, genre, studio, idxOf(filters), page)
            }
        }
    }

    /**
     * 검색 결과가 0개면 다시 찾기 (망가요미판과 같은 방법): 품번 모양("YMDD177" → "YMDD-177") · 기호 뺀 검색어 · 앞쪽 단어 ·
     * 띄어쓰기 뺀 검색어 · 앞부분 — 최대 6번, 글자·숫자만 비교해 검색어가 든 작품만
     */
    private fun respell(q: String, filters: AnimeFilterList): AnimesPage? {
        fun squash(x: String) = java.text.Normalizer.normalize(x, java.text.Normalizer.Form.NFC).replace(Regex("[^\\p{L}\\p{N}]"), "").lowercase()
        val want = squash(q)
        if (want.length < 2) return null
        val tries = LinkedHashSet<String>()
        fun add(t: String) {
            if (t.length >= 2 && t != q) tries.add(t)
        }
        CODE_QUERY.matchEntire(q)?.let { m -> add("${m.groupValues[1]}-${m.groupValues[2]}${m.groupValues[3]}".uppercase()) }
        val plain = q.replace(Regex("[^\\p{L}\\p{N}\\s]+"), " ").replace(Regex("\\s+"), " ").trim()
        val words = plain.split(" ").filter { it.isNotEmpty() }
        val joined = q.replace(Regex("\\s+"), "")
        add(plain)
        if (words.size > 2) add(words.dropLast(1).joinToString(" "))
        if (words.size > 1) add(words.take((words.size + 1) / 2).joinToString(" "))
        add(joined)
        if (joined.length > 2) add(joined.take(maxOf(2, (joined.length + 1) / 2)))
        for (t in tries.take(6)) {
            val hit = runCatching {
                client.newCall(searchAnimeRequest(1, t, filters)).execute().use { searchAnimeParse(it) }.animes.filter { squash(it.title).contains(want) }
            }.getOrDefault(emptyList())
            if (hit.isNotEmpty()) return AnimesPage(hit, false)
        }
        return null
    }

    private fun prefIds(kind: String, text: String): List<String> {
        val label = mapOf("actor" to "배우", "genre" to "장르", "studio" to "제작사")[kind]
        val ids = mutableListOf<String>()
        val hh = headersBuilder().set("Referer", "$baseUrl/search/preference/").set("X-Requested-With", "XMLHttpRequest")
            .set("Accept", "application/json,*/*").build()
        fun norm(x: String) = x.replace(Regex("\\s+"), "").lowercase()
        for (nm in text.split(Regex("[,，、]")).map { it.trim() }.filter { it.isNotEmpty() }.take(5)) {
            val arr = client.newCall(GET("$baseUrl/search/autocomplete/?type=$kind&q=${enc(nm)}&limit=10", hh)).execute().use { r ->
                if (r.code != 200) throw Exception("이름 찾기 실패 [HTTP ${r.code}]")
                runCatching { JSONObject(r.body.string()).optJSONArray("results") }.getOrNull() ?: JSONArray()
            }
            val res = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
            val hit = res.firstOrNull { o -> listOf("name", "name_en", "name_jp").any { norm(o.optString(it)) == norm(nm) } } ?: res.firstOrNull()
                ?: throw Exception("$label \"$nm\" 을(를) 사이트에서 찾지 못했어요")
            val id = hit.optString("id")
            if (id.isNotEmpty() && id !in ids) ids.add(id)
        }
        return ids
    }

    private fun prefSearch(actor: String, genre: String, studio: String, idx: IntArray, page: Int): AnimesPage {
        val pr = mutableListOf<String>()
        for ((kind, key, text) in listOf(Triple("actor", "actors", actor), Triple("genre", "genres", genre), Triple("studio", "studios", studio))) {
            if (text.isEmpty()) continue
            val ids = prefIds(kind, text)
            if (ids.isNotEmpty()) pr.add("$key=${ids.joinToString(",")}")
        }
        val sort = PREF_SORT[ORDERS.getOrNull(idx[1])?.second ?: "date"] ?: "latest"
        if (sort != "latest") pr.add("sort=$sort")
        val slug = CATS.getOrNull(idx[0])?.second.orEmpty()
        if (slug == "ltx") {
            val g = pr.indexOfFirst { it.startsWith("genres=") }
            if (g >= 0) pr[g] = pr[g] + "," + ltxId() else pr.add("genres=${ltxId()}")
        } else if (slug.isNotEmpty()) {
            pr.add("board=$slug")
        }
        if (page > 1) pr.add("page=$page")
        val html = client.newCall(GET("$baseUrl/search/results/?${pr.joinToString("&")}", resultsHeaders())).execute().use { r ->
            if (r.code != 200) throw Exception("내취향 검색 실패 [HTTP ${r.code}]")
            r.body.string()
        }
        val list = cards(html, true)
        return AnimesPage(list, list.isNotEmpty() && hasNext(html, page))
    }

    override fun searchAnimeRequest(page: Int, query: String, filters: AnimeFilterList): Request {
        val idx = idxOf(filters)
        val q = query.trim()
        if (q.isEmpty()) filters.filterIsInstance<TabRule.RuleFilter>().firstOrNull()?.let { TabRule.apply(prefs(), it.state, idx) }
        return listRequest(idx, q, page, filters.filterIsInstance<BackFilter>().firstOrNull()?.state ?: 0)
    }

    override fun searchAnimeParse(response: Response): AnimesPage = parseList(response)

    // ================= 작품 정보 =================
    override fun getAnimeUrl(anime: SAnime): String = baseUrl + anime.url

    override fun animeDetailsRequest(anime: SAnime): Request = GET(baseUrl + anime.url, h())

    private fun unesc(s: String) = UNI_ESC.replace(s) { it.groupValues[1].toInt(16).toChar().toString() }.replace("\\/", "/")

    private fun playerUrls(html: String): List<String> {
        val out = mutableListOf<String>()
        PLAYER_URL.findAll(html.replace("&quot;", "\"")).forEach { m ->
            val u = org.jsoup.parser.Parser.unescapeEntities(unesc(m.value), false).trimEnd('\\')
            if (u !in out) out.add(u)
        }
        if (out.isEmpty()) {
            Jsoup.parse(html).selectFirst("iframe[src]")?.attr("src")?.takeIf { !it.startsWith("about:") }?.let { out.add(it) }
        }
        return out
    }

    private fun uploadMs(html: String): Long {
        val t = UPLOAD_TIME.find(html) ?: return 0L
        val (y, mo, d, hh, mm) = t.destructured
        return Calendar.getInstance(KST).apply {
            clear()
            set(y.toInt(), mo.toInt() - 1, d.toInt(), hh.toInt(), mm.toInt())
        }.timeInMillis
    }

    override fun animeDetailsParse(response: Response): SAnime {
        val html = bodyOf(response)
        val doc = Jsoup.parse(html, baseUrl)
        val name = doc.selectFirst("h1")?.text()?.trim().orEmpty()
            .ifEmpty { doc.title().replace(Regex("""\s*:\s*아보보\s*$"""), "").trim() }
        val urls = playerUrls(html)
        var img = urls.firstNotNullOfOrNull { COVER.find(it)?.groupValues?.get(1) }?.let { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrDefault(it) }
        if (img.isNullOrEmpty()) img = doc.selectFirst("meta[property=og:image]")?.attr("content")
        val aside = html.substringAfter("<aside", "").substringBefore("</aside>")
        val rows = ROW.findAll(aside).mapNotNull { m ->
            val k = Jsoup.parse(m.groupValues[1]).text().trim()
            val v = Jsoup.parse(m.groupValues[2]).text().trim()
            if (k.isNotEmpty() && v.isNotEmpty()) k to v else null
        }.toList()
        val genres = Jsoup.parse(aside).select("a[href^=/content/genre/]").map { it.text().trim() }.filter { it.isNotEmpty() }.distinct()
        val desc = mutableListOf<String>()
        capLine(urls.firstOrNull())?.let { desc.add(it) }
        doc.selectFirst("div[class^=prose]")?.text()?.trim()?.takeIf { it.isNotEmpty() }?.let { desc.add(it) }
        rows.filter { it.first != "장르" }.forEach { desc.add("${it.first}: ${it.second}") }
        fun row(k: String) = rows.firstOrNull { it.first.contains(k) }?.second
        return SAnime.create().apply {
            title = name
            thumbnail_url = img
            author = row("제작")
            artist = row("배우")
            genre = genres.joinToString(", ").ifEmpty { null }
            status = SAnime.COMPLETED
            update_strategy = AnimeUpdateStrategy.ONLY_FETCH_ONCE
            description = desc.joinToString("\n")
        }
    }

    // 자막 표시: 첫 플레이어 화면(5초 안)에서 CAP_SID·HAS_CAPTION 확인
    private fun capLine(player: String?): String? {
        if (player == null || pref(PREF_SUB, "true") == "false") return null
        val body = runCatching {
            client.newBuilder().callTimeout(5, TimeUnit.SECONDS).build()
                .newCall(GET(player, h())).execute().use { if (it.code == 200) it.body.string() else "" }
        }.getOrDefault("")
        if (body.isEmpty()) return null
        return if (CAP_SID.containsMatchIn(body) && !NO_CAPTION.containsMatchIn(body)) "자막: 한국어 자막 있음" else "자막: 없음"
    }

    // ================= 회차 (영상마다 하나, 보통 "본편") =================
    override fun episodeListRequest(anime: SAnime): Request = GET(baseUrl + anime.url, h())

    override fun episodeListParse(response: Response): List<SEpisode> {
        val html = bodyOf(response)
        val urls = playerUrls(html)
        val ms = uploadMs(html)
        return urls.mapIndexed { i, u ->
            SEpisode.create().apply {
                url = u
                name = if (urls.size > 1) "영상 ${i + 1}" else "본편"
                episode_number = (i + 1).toFloat()
                date_upload = ms
            }
        }.reversed()
    }

    // ================= 재생 =================
    override suspend fun getVideoList(episode: SEpisode): List<Video> = withContext(Dispatchers.IO) {
        // 정해진 길이 안 되면 숨은 화면으로 사이트 플레이어가 부른 영상 주소를 씀 (사이트가 재생 방식을 바꿔도 버티게, 자막은 없음)
        val direct = runCatching { directVideos(episode) }
        direct.exceptionOrNull()?.let { if (it is kotlinx.coroutines.CancellationException) throw it }
        direct.getOrNull()?.takeIf { it.isNotEmpty() }?.let { return@withContext it }
        val page = if (episode.url.startsWith("http")) episode.url else baseUrl + episode.url
        val (sniffed, why) = WebSniff.fallback(client, page, "$baseUrl/", h()["User-Agent"], "$LABEL (웹뷰)")
        sniffed?.let { return@withContext HlsQuality.sort(prefs(), it) }
        throw Exception("${direct.exceptionOrNull()?.message ?: "영상 없음"} · 웹뷰로도 못 찾음 [$why]")
    }

    private fun directVideos(episode: SEpisode): List<Video> {
        val player = if (episode.url.contains("/v.php")) {
            episode.url
        } else {
            client.newCall(GET(baseUrl + episode.url, h())).execute().use { playerUrls(bodyOf(it)).firstOrNull() }
                ?: throw Exception("플레이어 주소를 못 찾았어요")
        }
        val origin = Regex("^https?://[^/]+").find(player)?.value ?: PLAYER_ORIGIN
        var why = ""
        val body = runCatching {
            client.newCall(GET(player, h())).execute().use { r ->
                if (r.code >= 400) {
                    why = "플레이어 HTTP ${r.code}"
                    ""
                } else {
                    r.body.string()
                }
            }
        }.getOrElse {
            why = "플레이어 접속 실패"
            ""
        }
        val found = mutableListOf<String>()
        fun add(raw: String) {
            val u = org.jsoup.parser.Parser.unescapeEntities(unesc(raw), false)
            if (u.startsWith("http") && !SKIP_MEDIA.containsMatchIn(u) && u !in found) found.add(u)
        }
        DATA_SRC.findAll(body).forEach { add(it.groupValues[1]) }
        SOURCE_SRC.findAll(body).forEach { add(it.groupValues[1]) }
        if (found.isEmpty()) ANY_MEDIA.findAll(body).forEach { add(it.value) }
        if (found.isEmpty()) throw Exception("영상 주소를 못 찾았어요 [${why.ifEmpty { "플레이어 화면에 영상 주소 없음" }} · 화면 ${body.length}자]")
        val vh = Headers.Builder().set("Referer", "$origin/").set("Accept", "*/*").build()
        val (subs, info) = if (pref(PREF_SUB, "true") != "false") {
            runCatching { fetchSubs(body, player) }.getOrElse { emptyList<Track>() to "자막 오류" }
        } else {
            emptyList<Track>() to ""
        }
        val out = found.mapIndexed { i, u ->
            val hls = u.contains(".m3u8", true)
            val q = HlsQuality.withRes("$LABEL ${if (hls) "HLS" else "MP4"}${if (i > 0) " #${i + 1}" else ""}", u) + if (info.isNotEmpty()) " · $info" else ""
            Video(u, q, u, vh, subs)
        }
        return HlsQuality.sort(prefs(), out)
    }

    override fun videoListParse(response: Response): List<Video> = throw UnsupportedOperationException()

    // ---------- 자막: caption.php boot → 조각마다 key → AES-GCM(=CTR, 카운터 2부터) 풀기 → [[시작, 끝, 글]] ----------
    private fun b64u(v: String): ByteArray =
        Base64.decode(v.replace('+', '-').replace('/', '_').trimEnd('='), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    private fun gcmOpen(key: ByteArray, iv: ByteArray, data: ByteArray): ByteArray {
        val ctr = ByteArray(16)
        System.arraycopy(iv, 0, ctr, 0, minOf(12, iv.size))
        ctr[15] = 2
        val c = Cipher.getInstance("AES/CTR/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(ctr))
        return c.doFinal(data, 0, data.size - 16)
    }

    private fun vttTime(t: Double): String {
        val ms = maxOf(0L, Math.round(t * 1000))
        return "%02d:%02d:%02d.%03d".format(ms / 3600000, (ms / 60000) % 60, (ms / 1000) % 60, ms % 1000)
    }

    private fun fetchSubs(body: String, player: String): Pair<List<Track>, String> {
        val sidRaw = CAP_SID.find(body)?.groupValues?.get(1) ?: return emptyList<Track>() to "자막 없음"
        if (NO_CAPTION.containsMatchIn(body)) return emptyList<Track>() to "자막 없음"
        val origin = Regex("^https?://[^/]+").find(player)?.value ?: PLAYER_ORIGIN
        val ch = headersBuilder().set("Referer", player).set("Accept", "application/json,*/*").build()
        val sid = enc(sidRaw)
        val sc = client.newBuilder().callTimeout(8, TimeUnit.SECONDS).build()
        val boot = sc.newCall(GET("$origin/caption.php?a=boot&sid=$sid", ch)).execute().use { r ->
            if (r.code != 200) return emptyList<Track>() to "자막 목록 HTTP ${r.code}"
            runCatching { JSONObject(r.body.string()) }.getOrNull() ?: return emptyList<Track>() to "자막 목록 못 받음"
        }
        val arr = boot.optJSONArray("segs") ?: JSONArray()
        val segs = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.filter { it.optString("ct").isNotEmpty() && it.optString("iv").isNotEmpty() }
        if (segs.isEmpty()) return emptyList<Track>() to "자막 없음"
        val deadline = System.currentTimeMillis() + SUB_BUDGET_MS
        val cues = java.util.Collections.synchronizedList(mutableListOf<Triple<Double, Double, String>>())
        val done = AtomicInteger(0)
        val pool = Executors.newFixedThreadPool(minOf(SUB_PARALLEL, segs.size))
        try {
            segs.forEach { sg ->
                pool.execute {
                    var ok = false
                    var tryNo = 0
                    while (tryNo < 2 && !ok && System.currentTimeMillis() < deadline) {
                        tryNo++
                        runCatching {
                            sc.newCall(GET("$origin/caption.php?a=key&sid=$sid&i=${sg.opt("i")}", ch)).execute().use { r ->
                                val text = r.body.string()
                                if (r.code == 403 || r.code == 429) {
                                    val wait = (runCatching { JSONObject(text).optInt("retry", 3) }.getOrDefault(3)).coerceIn(1, 4)
                                    Thread.sleep(wait * 1000L)
                                    return@runCatching
                                }
                                if (r.code != 200) return@runCatching
                                val k = JSONObject(text).optString("k")
                                val plain = String(gcmOpen(b64u(k), b64u(sg.optString("iv")), b64u(sg.optString("ct"))), Charsets.UTF_8)
                                val list = JSONArray(plain)
                                for (j in 0 until list.length()) {
                                    val c = list.optJSONArray(j) ?: continue
                                    val t = c.optString(2).trim()
                                    if (c.length() >= 3 && t.isNotEmpty()) cues.add(Triple(c.optDouble(0), c.optDouble(1), c.optString(2)))
                                }
                                ok = true
                            }
                        }
                    }
                    if (ok) done.incrementAndGet()
                }
            }
            pool.shutdown()
            pool.awaitTermination(maxOf(1L, deadline - System.currentTimeMillis()) + 500, TimeUnit.MILLISECONDS)
        } finally {
            pool.shutdownNow()
        }
        val sorted = synchronized(cues) { cues.sortedBy { it.first } }
        if (sorted.isEmpty()) return emptyList<Track>() to "자막 풀기 실패 (${done.get()}/${segs.size})"
        val sb = StringBuilder("WEBVTT\n\n")
        sorted.forEachIndexed { i, c ->
            sb.append(i + 1).append('\n').append(vttTime(c.first)).append(" --> ").append(vttTime(maxOf(c.second, c.first + 0.5))).append('\n')
                .append(c.third.replace("\r", "").replace(Regex("\n{2,}"), "\n")).append("\n\n")
        }
        val url = LocalProxy.file(sb.toString(), "ko.vtt", "text/vtt; charset=utf-8")
        val part = if (done.get() < segs.size) " (${done.get()}/${segs.size}조각)" else ""
        return listOf(Track(url, "한국어")) to "자막 ${sorted.size}줄$part"
    }

    // ================= 필터 =================
    private fun ruleText(i: IntArray): String {
        val r = RANKS.getOrNull(i.getOrElse(2) { 0 })
        if (r == null || r.second.isEmpty()) return "${CATS[i[0]].first} · ${ORDERS[i[1]].first}"
        return if (r.second.startsWith("now:") && rankBoard(i[0]).isNotEmpty()) "${r.first} · ${CATS[i[0]].first}" else r.first
    }

    override fun getFilterList(): AnimeFilterList {
        val n = pref(PREF_NOTE)
        val top = listOf<AnimeFilter<*>>(
            AnimeFilter.Header("📡 주소: ${hostOf(baseUrl)} · 자동 찾기 ${if (pref(PREF_FOLLOW, "true") == "false") "꺼짐" else "켜짐"}${if (n.isNotEmpty()) " · 🔎 $n" else ""}"),
        ) + ExtStatus.notes(KEY).map { AnimeFilter.Header(it) } + listOf(
            AnimeFilter.Header("분류·정렬은 검색어 없이 필터 적용 · 검색창에 새 주소를 붙여 넣으면 그 주소로 바꿈"),
        )
        return AnimeFilterList(
            top + listOf(
                CatFilter(),
                OrderFilter(),
                AnimeFilter.Header("분류 \"전체\"는 검색어가 있을 때 모든 게시판에서 찾음 (목록은 모자이크제거) · \"LTX\"는 LTX 장르(검색어가 있으면 전체 검색)"),
                RankFilter(),
                BackFilter(),
                AnimeFilter.Header("랭킹을 고르면 정렬 무시 · 현재 랭킹은 분류의 게시판으로(전체·LTX는 모든 게시판) · 기록 시점은 \"랭킹 기록\"만 · 한 쪽(20개)으로 끝"),
                AnimeFilter.Header("내취향 검색: 아래 칸을 채우면 검색어는 무시 (여러 개는 쉼표로, 모두 만족하는 영상만)"),
                ActorFilter(),
                GenreFilter(),
                StudioFilter(),
            ) + TabRule.filters(prefs(), ruleSizes(), ruleText(DEFAULT_POPULAR) to ruleText(DEFAULT_LATEST), ::ruleText),
        )
    }

    class CatFilter : AnimeFilter.Select<String>("분류", CATS.map { it.first }.toTypedArray())
    class OrderFilter : AnimeFilter.Select<String>("정렬", ORDERS.map { it.first }.toTypedArray())
    class RankFilter : AnimeFilter.Select<String>("랭킹", RANKS.map { it.first }.toTypedArray())
    class BackFilter : AnimeFilter.Select<String>("랭킹 기록 시점", Array(30) { if (it == 0) "가장 최근 기록" else "${it}개 전 기록" })
    class ActorFilter : AnimeFilter.Text("배우 (예: 카와키타 사이카)")
    class GenreFilter : AnimeFilter.Text("장르 (예: 거유, 질내사정)")
    class StudioFilter : AnimeFilter.Text("제작사 (예: FALENO)")

    // ================= 설정 =================
    override fun setupPreferenceScreen(screen: PreferenceScreen) {
        val ctx = screen.context
        EditTextPreference(ctx).apply {
            key = PREF_DOMAIN
            title = "아보보 주소"
            summary = "비워 두면 기본·자동 주소를 씁니다. 직접 넣은 주소가 우선이고, 더 새 주소가 확인되면 자동으로 바뀝니다.\n현재 주소: $baseUrl"
            dialogMessage = "https:// 로 시작하는 주소 (또는 검색창에 붙여 넣기)"
            setDefaultValue("")
            setOnPreferenceChangeListener { _, newValue ->
                val input = hostOf(newValue as String)
                if (input.isEmpty() || HOST_REGEX.matches(input)) {
                    true
                } else {
                    Toast.makeText(ctx, "올바른 주소 형식이 아닙니다 (예: $DEFAULT_BASE_URL)", Toast.LENGTH_LONG).show()
                    false
                }
            }
        }.also(screen::addPreference)
        ListPreference(ctx).apply {
            key = PREF_FOLLOW
            title = "새 주소 자동 따라가기"
            entries = arrayOf("켬", "끔")
            entryValues = arrayOf("true", "false")
            setDefaultValue("true")
            summary = "%s\n저장소 주소 목록·넘겨 주는 주소를 확인해 새 주소로 바꿉니다."
        }.also(screen::addPreference)
        ListPreference(ctx).apply {
            key = PREF_SUB
            title = "자막 가져오기"
            entries = arrayOf("켬", "끔")
            entryValues = arrayOf("true", "false")
            setDefaultValue("true")
            summary = "%s\n플레이어의 한국어 자막을 받아 풀어서 붙입니다. 재생 시작이 몇 초 늦어질 수 있어요."
        }.also(screen::addPreference)
        HlsQuality.addPreference(screen)
    }

    companion object {
        private const val KEY = "avovo"
        private const val LABEL = "아보보"
        private const val DEFAULT_BASE_URL = "https://03.avovo.net"
        private const val PLAYER_ORIGIN = "https://play.cdnvplay.com"
        private const val DOMAINS_URL = "https://raw.githubusercontent.com/insid0909-max/my-ext/main/domains.json"
        private const val PREF_DOMAIN = "pref_domain_key"
        private const val PREF_AUTO_DOMAIN = "pref_domain_key_auto"
        private const val PREF_FOLLOW = "pref_auto_follow"
        private const val PREF_SUB = "pref_subtitles"
        private const val PREF_NOTE = "pref_listed_note"
        private const val PREF_LISTED_AT = "pref_listed_at"
        private const val PREF_LTX_ID = "pref_ltx_genre"
        private const val LTX_GENRE = "756" // 사이트 장르 번호 (바뀌면 이름 "LTX" 로 다시 찾음)
        private val RANK_NO = Regex("""\d{1,3}""")
        private val H2_OPEN = Regex("""<h2[\s>]""", RegexOption.IGNORE_CASE)
        private val ARCHIVE_KEY = Regex("""[?&;](date|week|month)=(\d{4}-W?\d{2}(?:-\d{2})?)""")
        private const val SUB_BUDGET_MS = 15_000L
        private const val SUB_PARALLEL = 12

        private val KST = TimeZone.getTimeZone("Asia/Seoul")
        private val HOST_REGEX = Regex("""^(?:(\d{1,3})\.)?avovo(\d{0,3})\.[a-z]{2,6}$""")
        private val CODE_QUERY = Regex("""^\s*([a-z]{2,6})[\s_-]*(\d{2,5})([a-z]?)\s*$""", RegexOption.IGNORE_CASE)
        private val PASTE_REGEX = Regex("""^(?:https?://)?((?:\d{1,3}\.)?avovo\d{0,3}\.[a-z]{2,6})(/[^#]*)?$""", RegexOption.IGNORE_CASE)
        private val WORK_PATH = Regex("""^/v/[a-z0-9]+/\d+/""", RegexOption.IGNORE_CASE)
        private val CARD_LINK = Regex("""^(?:https?://[^/]+)?(/v/[a-z0-9]+/\d+/)(?:\?.*)?$""", RegexOption.IGNORE_CASE)
        private val SITE_MARK = Regex("""href="/v/[a-z0-9]+/\d+/"""", RegexOption.IGNORE_CASE)
        private val PLAYER_URL = Regex("""https?:(?:\\/|/){2}play\.[a-z0-9.-]+(?:\\/|/)v\.php[^"'<>\s]*?(?=["'<>\s]|\\"|$)""", RegexOption.IGNORE_CASE)
        private val UNI_ESC = Regex("""\\u([0-9a-fA-F]{4})""")
        private val COVER = Regex("""[?&]cover=([^&\s]+)""")
        private val ROW = Regex("""<div[^>]*>\s*<span[^>]*>([^<]{1,10})</span>([\s\S]*?)</div>""")
        private val UPLOAD_TIME = Regex("""<time[^>]*>\s*(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})""")
        private val CAP_SID = Regex("""CAP_SID\s*=\s*"([^"]+)"""")
        private val NO_CAPTION = Regex("""HAS_CAPTION\s*=\s*false""")
        private val DATA_SRC = Regex("""data-src="([^"]+\.(?:mp4|m3u8)[^"]*)"""", RegexOption.IGNORE_CASE)
        private val SOURCE_SRC = Regex("""<source[^>]+src="([^"]+)"""", RegexOption.IGNORE_CASE)
        private val ANY_MEDIA = Regex("""https?:(?:\\/|/){2}[^"'\s<>\\]+?\.(?:mp4|m3u8)(?:\?[^"'\s<>\\]*)?""", RegexOption.IGNORE_CASE)
        private val SKIP_MEDIA = Regex("""_(?:preview|sprite|poster)\.""", RegexOption.IGNORE_CASE)

        // 분류: 0 = 전체(검색은 모든 게시판, 목록은 모자이크제거)
        private val CATS = listOf(
            "전체" to "",
            "일본 유모야동" to "jav",
            "일본 아마추어야동" to "javmgs",
            "일본 노모야동" to "javu",
            "일본 FC2야동" to "javfc2",
            "모자이크제거야동" to "javremove",
            "일본 유출야동" to "javleak",
            "LTX" to "ltx",
        )

        // 랭킹: 현재(기간·게시판) · 기록(기간·몇 번째 전) · 명예의 전당(묶음 제목으로 찾음)
        private val RANKS = listOf(
            "끔" to "",
            "현재 랭킹 · 일간" to "now:daily",
            "현재 랭킹 · 주간" to "now:weekly",
            "현재 랭킹 · 월간" to "now:monthly",
            "랭킹 기록 · 일간" to "arc:daily",
            "랭킹 기록 · 주간" to "arc:weekly",
            "랭킹 기록 · 월간" to "arc:monthly",
            "명예의 전당 · 역대 최고 점수" to "hof:역대 최고 점수",
            "명예의 전당 · 주간 1위 최다 보유" to "hof:주간 1위 최다 보유",
            "명예의 전당 · TOP 10 최장 연속" to "hof:TOP 10 최장 연속",
        )
        private val ORDERS = listOf("최신순" to "date", "조회순" to "views", "추천순" to "likes", "댓글순" to "comments")
        private val PREF_SORT = mapOf("date" to "latest", "views" to "views", "likes" to "likes", "comments" to "comments")
        private val DEFAULT_POPULAR = intArrayOf(0, 1, 0)
        private val DEFAULT_LATEST = intArrayOf(0, 0, 0)
    }
}
