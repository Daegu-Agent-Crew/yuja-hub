package com.daeguru.yujahub

import java.io.BufferedReader
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * 토큰이 저장되어 있을 때 Daegu-Agent-Crew 저장소에 GitHub 이슈를 직접 만든다.
 * 외부 네트워크 라이브러리 없이 HttpURLConnection + org.json만 쓴다.
 */
object GitHubIssues {

    data class Result(val number: Int?, val htmlUrl: String?, val error: String?)

    private const val API_BASE = "https://api.github.com"

    fun createIssue(
        token: String,
        repo: String,
        title: String,
        body: String
    ): Result {
        var conn: HttpURLConnection? = null
        try {
            val url = URL("$API_BASE/repos/${OWNER}/${repo}/issues")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15000
                readTimeout = 20000
                doOutput = true
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("User-Agent", "DaeguruReader-Android")
            }
            val payload = JSONObject()
                .put("title", title)
                .put("body", body)
                .toString()
            conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use(BufferedReader::readText).orEmpty()

            return if (code in 200..299) {
                val json = JSONObject(text)
                val number = json.optInt("number", -1)
                val htmlUrl = json.optString("html_url").takeIf { it.isNotBlank() }
                Result(if (number > 0) number else null, htmlUrl, null)
            } else {
                val message = try {
                    JSONObject(text).optString("message")
                } catch (e: Exception) {
                    ""
                }
                Result(null, null, "HTTP $code" + if (message.isNotBlank()) " · $message" else "")
            }
        } catch (e: Exception) {
            return Result(null, null, e.message ?: e.javaClass.simpleName)
        } finally {
            conn?.disconnect()
        }
    }

    fun newIssueUrl(repo: String, title: String, body: String): String {
        return "${GITHUB_WEB}/${OWNER}/${repo}/issues/new" +
            "?title=" + enc(title) +
            "&body=" + enc(body)
    }

    private fun enc(value: String): String =
        java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    const val OWNER = "Daegu-Agent-Crew"
    const val GITHUB_WEB = "https://github.com"
    const val PUBLIC_BOARD_URL = "https://daegu-agent-crew.github.io/public-board/"
    const val TOKEN_PAGE_URL = "https://github.com/settings/tokens"
}
