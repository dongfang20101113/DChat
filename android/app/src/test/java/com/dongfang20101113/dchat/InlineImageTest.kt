package com.dongfang20101113.dchat

import com.dongfang20101113.dchat.protocol.AttachmentKind
import com.dongfang20101113.dchat.ui.ChatItem
import com.dongfang20101113.dchat.ui.FileState
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class InlineImageTest {
    private fun file(name: String, bytes: Long) = ChatItem.FileItem(
        key = 1, fileId = "F1", fromNick = "a", fileName = name,
        size = bytes, hasThumbnail = false, kind = AttachmentKind.FILE,
    )

    @Test fun commonImagesRenderInlineWithoutDownloadingHugeFiles() {
        val photo = file("照片.JPG", 2L * 1024 * 1024)
        assertTrue(photo.isInlineImage)
        assertTrue(photo.shouldAutoDownload)
        assertFalse(file("movie.mp4", 2L * 1024 * 1024).isInlineImage)
        assertFalse(file("huge.png", 13L * 1024 * 1024).shouldAutoDownload)
        assertFalse(photo.copy(state = FileState.DONE).shouldAutoDownload)
    }
}
