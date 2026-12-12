package com.dongfang20101113.dchat

import com.dongfang20101113.dchat.protocol.MessageSearchLine
import com.dongfang20101113.dchat.protocol.base64EncodeString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MessageSearchTest {
    @Test fun parsesUnicodeHitAndCursor() {
        val hit = MessageSearchLine.parse(
            "MSEARCH_HIT req1 hall 42 12:30 ${base64EncodeString("小明")} ${base64EncodeString("你好 **世界**")}",
        ) as MessageSearchLine.Hit
        assertEquals(42L, hit.seq)
        assertEquals("小明", hit.sender)
        assertEquals("你好 **世界**", hit.excerpt)
        assertEquals(MessageSearchLine.End("req1", 17),
            MessageSearchLine.parse("MSEARCH_END req1 17"))
    }

    @Test fun rejectsBrokenHitAndParsesHistoryLocation() {
        assertNull(MessageSearchLine.parse("MSEARCH_HIT req hall nope 12:30 YQ== Yg=="))
        assertNull(MessageSearchLine.parse("MSEARCH_HIT req hall 2 12:30 !!! Yg=="))
        assertTrue(MessageSearchLine.parse("MSEARCH_OPENED hall 42") is MessageSearchLine.Opened)
    }
}
