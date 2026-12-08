package com.daily.reactlibrary

import android.content.Context
import android.widget.FrameLayout
import co.daily.view.VideoView

class DailyVideoHostView(context: Context) : FrameLayout(context) {
  private val videoView = VideoView(context)
  var clientId: Int = 0
  var participantId: String = ""
  var videoSource: String = "camera"

  init {
    addView(videoView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!instances.contains(this)) {
      instances.add(this)
    }
    refresh()
  }

  override fun onDetachedFromWindow() {
    instances.remove(this)
    videoView.track = null
    super.onDetachedFromWindow()
  }

  fun clearTrack() {
    appliedTrack = null
    videoView.track = null
  }

  private var appliedTrack: co.daily.model.MediaStreamTrack? = null

  fun refresh() {
    if (clientId == 0 || participantId.isEmpty()) {
      appliedTrack = null
      videoView.track = null
      return
    }
    val track = DailyClientRegistry.videoTrack(clientId, participantId, videoSource)
    if (appliedTrack === track) {
      return
    }
    appliedTrack = track
    videoView.track = track
  }

  fun setMirror(enabled: Boolean) {
    videoView.mirrorHorizontally = enabled
  }

  fun setFit(contain: Boolean) {
    videoView.videoScaleMode = if (contain) {
      VideoView.VideoScaleMode.FIT
    } else {
      VideoView.VideoScaleMode.FILL
    }
  }

  companion object {
    private val instances = ArrayList<DailyVideoHostView>()

    fun refreshAll() {
      instances.forEach { it.refresh() }
    }
  }
}
