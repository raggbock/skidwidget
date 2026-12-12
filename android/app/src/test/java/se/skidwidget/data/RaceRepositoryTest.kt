package se.skidwidget.data

import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class RaceRepositoryTest {
    @get:Rule val tmp = TemporaryFolder()
    private val server = MockWebServer()

    @Before fun start() = server.start()
    @After fun stop() = server.shutdown()

    private val body = """{"uppdaterad":"2026-11-29T06:00:00.000Z","races":[{"id":"fis-52091","sport":"langd",
        "serie":"Världscupen","ort":"Ruka","land":"FIN","gren":"20 km masstart fri stil","klass":"Herrar",
        "start":"2026-11-29T09:00:00.000Z","startTidKand":true,"svenskar":[{"namn":"Ebba Andersson","startnr":40}],
        "startlistaKlar":true,"tv":null,"tvSakerhet":null,"kalla":"https://x","framtida":1}],"fel":{}}"""

    private fun repo() = RaceRepository(tmp.root, OkHttpClient(), server.url("/").toString().trimEnd('/'))

    @Test fun refresh_parsesAndCaches() = runTest {
        server.enqueue(MockResponse().setBody(body))
        val r = repo().refresh()
        assertTrue(r.isSuccess)
        assertEquals("/api/races", server.takeRequest().path)
        assertEquals("Ebba Andersson", repo().cached()!!.races[0].svenskar[0].namn)
    }

    @Test fun refresh_failureKeepsCache() = runTest {
        server.enqueue(MockResponse().setBody(body))
        repo().refresh()
        server.enqueue(MockResponse().setResponseCode(500))
        val r = repo().refresh()
        assertTrue(r.isFailure)
        assertEquals(1, repo().cached()!!.races.size)
    }

    @Test fun cached_nullWhenEmpty() = assertEquals(null, repo().cached())
}
