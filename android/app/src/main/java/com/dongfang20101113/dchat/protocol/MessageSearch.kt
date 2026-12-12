package com.dongfang20101113.dchat.protocol

/** The server's bounded, room-scoped message search response. */
sealed interface MessageSearchLine {
    data class Hit(
        val requestId: String, val roomId: String, val seq: Long,
        val time: String, val sender: String, val excerpt: String,
    ) : MessageSearchLine
    data class End(val requestId: String, val nextBefore: Long) : MessageSearchLine
    data class Error(val requestId: String, val reason: String) : MessageSearchLine
    data class Opened(val roomId: String, val seq: Long) : MessageSearchLine

    companion object {
        fun parse(raw: String): MessageSearchLine? {
            val msg = parseLine(raw)
            val words = msg.rest.split(' ').filter { it.isNotEmpty() }
            fun decoded(value: String): String? = base64Decode(value)?.toString(Charsets.UTF_8)
            return when (msg.command) {
                "MSEARCH_HIT" -> if (words.size >= 6) {
                    val seq = words[2].toLongOrNull()
                    val sender = decoded(words[4])
                    val excerpt = decoded(words[5])
                    if (seq != null && sender != null && excerpt != null)
                        Hit(words[0], words[1], seq, words[3].takeUnless { it == "-" } ?: "", sender, excerpt)
                    else null
                } else null
                "MSEARCH_END" -> if (words.size >= 2)
                    words[1].toLongOrNull()?.let { End(words[0], it) } else null
                "MSEARCH_ERROR" -> if (words.size >= 2)
                    decoded(words[1])?.let { Error(words[0], it) } else null
                "MSEARCH_OPENED" -> if (words.size >= 2)
                    words[1].toLongOrNull()?.let { Opened(words[0], it) } else null
                else -> null
            }
        }
    }
}
