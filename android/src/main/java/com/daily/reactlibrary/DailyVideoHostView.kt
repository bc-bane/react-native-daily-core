package com.daily.reactlibrary

import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import co.daily.view.VideoView
import co.daily.webrtc.RendererCommon
import co.daily.webrtc.SurfaceViewRenderer

class DailyVideoHostView(context: Context) : FrameLayout(context) {
  private val videoView = VideoView(context)
  var clientId: Int = 0
  var participantId: String = ""
  var videoSource: String = "camera"
    set(value) {
      field = value
      applyFit()
    }

  private var objectFit: String? = "cover"
  private var boundRenderer: View? = null
  private var placedWidth = Int.MIN_VALUE
  private var placedHeight = Int.MIN_VALUE
  private var placedLeft = Int.MIN_VALUE
  private var placedTop = Int.MIN_VALUE
  private val configurationCallbacks = object : ComponentCallbacks {
    override fun onConfigurationChanged(newConfig: Configuration) {
      placedWidth = Int.MIN_VALUE
      post { applyFit() }
    }

    override fun onLowMemory() {}
  }

  init {
    setBackgroundColor(Color.BLACK)
    addView(videoView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER))
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!instances.contains(this)) {
      instances.add(this)
    }
    context.registerComponentCallbacks(configurationCallbacks)
    refresh()
    applyFit()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w != oldw || h != oldh) {
      placedWidth = Int.MIN_VALUE
      applyFit()
    }
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    super.onLayout(changed, left, top, right, bottom)
    if (showsEntireFrame(videoSource, objectFit)) {
      placeShare()
    }
  }

  override fun onDetachedFromWindow() {
    context.unregisterComponentCallbacks(configurationCallbacks)
    instances.remove(this)
    boundRenderer = null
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
    applyFit()
  }

  fun setMirror(enabled: Boolean) {
    videoView.mirrorHorizontally = enabled
  }

  fun setFit(contain: Boolean) {
    objectFit = if (contain) "contain" else "cover"
    applyFit()
  }

  /** Fit a screen share to the visible display. The shorter side (width on the
   * cover screen) limits the frame, and the leftover side is black bars. */
  private fun applyFit() {
    val fit = showsEntireFrame(videoSource, objectFit)
    videoView.videoScaleMode = if (fit) VideoView.VideoScaleMode.FIT else VideoView.VideoScaleMode.FILL
    if (!fit) {
      place(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, 0, 0, Gravity.CENTER)
      return
    }
    placeShare()
  }

  private fun placeShare() {
    val visible = visibleInWindow()
    if (visible.width() <= 0 || visible.height() <= 0) {
      return
    }
    val renderer = videoView.getChildAt(0) as? SurfaceViewRenderer
    if (renderer != null && boundRenderer !== renderer) {
      boundRenderer = renderer
      renderer.setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT)
      renderer.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
        if (showsEntireFrame(videoSource, objectFit)) {
          placeShare()
        }
      }
    }
    val frame = renderer?.let { frameSize(it) }
    val fitted = if (frame != null) {
      letterbox(frame.first, frame.second, visible.width(), visible.height())
    } else {
      null
    }
    val updated = if (fitted == null) {
      place(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, 0, 0, Gravity.CENTER)
    } else {
      val left = visible.left + (visible.width() - fitted.width) / 2
      val top = visible.top + (visible.height() - fitted.height) / 2
      place(fitted.width, fitted.height, left, top, Gravity.TOP or Gravity.LEFT)
    }
    if (updated) {
      renderer?.let { matchRenderer(it) }
    }
  }

  private fun place(width: Int, height: Int, left: Int, top: Int, gravity: Int): Boolean {
    if (width == placedWidth && height == placedHeight && left == placedLeft && top == placedTop) {
      return false
    }
    placedWidth = width
    placedHeight = height
    placedLeft = left
    placedTop = top
    val params = videoView.layoutParams as LayoutParams
    params.width = width
    params.height = height
    params.gravity = gravity
    params.leftMargin = left
    params.topMargin = top
    videoView.layoutParams = params
    return true
  }

  private fun matchRenderer(renderer: View) {
    val params = renderer.layoutParams ?: return
    if (params.width == LayoutParams.MATCH_PARENT && params.height == LayoutParams.MATCH_PARENT) {
      return
    }
    params.width = LayoutParams.MATCH_PARENT
    params.height = LayoutParams.MATCH_PARENT
    renderer.layoutParams = params
  }

  /** Portion of this view the current window actually shows. A fold can leave
   * the tile at the other display's size, and the cover screen then clips it. */
  private fun visibleInWindow(): Rect {
    val local = Rect(0, 0, width, height)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || width <= 0 || height <= 0) {
      return local
    }
    val bounds = try {
      context.getSystemService(WindowManager::class.java)?.currentWindowMetrics?.bounds
    } catch (error: Exception) {
      null
    } ?: return local
    val location = IntArray(2)
    getLocationOnScreen(location)
    val visible = Rect(location[0], location[1], location[0] + width, location[1] + height)
    if (!visible.intersect(bounds)) {
      return local
    }
    visible.offset(-location[0], -location[1])
    return visible
  }

  private fun frameSize(renderer: View): Pair<Int, Int>? {
    var type: Class<*>? = renderer.javaClass
    while (type != null) {
      try {
        val widthField = type.getDeclaredField("rotatedFrameWidth")
        val heightField = type.getDeclaredField("rotatedFrameHeight")
        widthField.isAccessible = true
        heightField.isAccessible = true
        val frameWidth = widthField.getInt(renderer)
        val frameHeight = heightField.getInt(renderer)
        if (frameWidth > 0 && frameHeight > 0) {
          return frameWidth to frameHeight
        }
        return null
      } catch (error: Exception) {
        type = type.superclass
      }
    }
    return null
  }

  companion object {
    private val instances = ArrayList<DailyVideoHostView>()

    fun refreshAll() {
      instances.forEach { it.refresh() }
    }
  }
}
