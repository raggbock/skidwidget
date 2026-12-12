package se.skidwidget.data

import kotlinx.serialization.Serializable

@Serializable
data class Athlete(val namn: String, val startnr: Int? = null)

@Serializable
data class TvInfo(val kanal: String, val stream: String? = null)

@Serializable
data class Race(
    val id: String,
    val sport: String,
    val serie: String,
    val ort: String,
    val land: String,
    val gren: String,
    val klass: String,
    val start: String,
    val startTidKand: Boolean = true,
    val svenskar: List<Athlete> = emptyList(),
    val startlistaKlar: Boolean = false,
    val tv: List<TvInfo>? = null,
    val tvSakerhet: String? = null,
    val kalla: String = "",
)

@Serializable
data class RacesPayload(
    val uppdaterad: String? = null,
    val races: List<Race> = emptyList(),
    val fel: Map<String, String> = emptyMap(),
)
