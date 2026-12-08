package com.daily.reactlibrary

import android.graphics.Bitmap

internal class I420Bytes(
  val width: Int,
  val height: Int,
  val dataY: ByteArray,
  val dataU: ByteArray,
  val dataV: ByteArray,
  val strideY: Int,
  val strideU: Int,
  val strideV: Int,
)

internal fun bitmapToI420(source: Bitmap): I420Bytes {
  val bitmap = if (source.config == Bitmap.Config.HARDWARE) {
    source.copy(Bitmap.Config.ARGB_8888, false) ?: source
  } else {
    source
  }
  val width = bitmap.width - bitmap.width % 2
  val height = bitmap.height - bitmap.height % 2
  if (width < 2 || height < 2) {
    throw IllegalArgumentException("A captured frame needs positive even dimensions")
  }
  val pixels = IntArray(width * height)
  bitmap.getPixels(pixels, 0, width, 0, 0, width, height)
  if (bitmap !== source) bitmap.recycle()
  val chromaWidth = width / 2
  val chromaHeight = height / 2
  val dataY = ByteArray(width * height)
  val dataU = ByteArray(chromaWidth * chromaHeight)
  val dataV = ByteArray(chromaWidth * chromaHeight)
  for (index in pixels.indices) {
    val color = pixels[index]
    dataY[index] = yFrom((color shr 16) and 0xff, (color shr 8) and 0xff, color and 0xff)
  }
  for (row in 0 until chromaHeight) {
    for (col in 0 until chromaWidth) {
      val color = pixels[(row * 2) * width + (col * 2)]
      val sample = row * chromaWidth + col
      dataU[sample] = chroma((color shr 16) and 0xff, (color shr 8) and 0xff, color and 0xff, true)
      dataV[sample] = chroma((color shr 16) and 0xff, (color shr 8) and 0xff, color and 0xff, false)
    }
  }
  return I420Bytes(width, height, dataY, dataU, dataV, width, chromaWidth, chromaWidth)
}

private fun yFrom(r: Int, g: Int, b: Int): Byte {
  val value = (66 * r + 129 * g + 25 * b + 128) shr 8
  return (value + 16).toByte()
}

private fun chroma(r: Int, g: Int, b: Int, u: Boolean): Byte {
  val value = if (u) {
    (-38 * r - 74 * g + 112 * b + 128) shr 8
  } else {
    (112 * r - 94 * g - 18 * b + 128) shr 8
  }
  return (value + 128).toByte()
}
