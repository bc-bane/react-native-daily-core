package com.daily.reactlibrary

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.Person

class TelecomCallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_ANSWER) {
      SystemCallCenter.answer()
      return START_NOT_STICKY
    }
    if (intent?.action == ACTION_END) {
      if (SystemCallCenter.pendingIncoming && !SystemCallCenter.wasAnswered()) {
        SystemCallCenter.decline()
      } else {
        SystemCallCenter.hangUpFromUi()
      }
      dropForeground()
      return START_NOT_STICKY
    }
    promote()
    SystemCallCenter.onServiceForegrounded()
    return START_NOT_STICKY
  }

  /** Phone-call plus camera and microphone while those devices are open.
   *  A phone-call service alone loses the camera when the app is backgrounded. */
  fun promote() {
    val notification = notification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val (camera, microphone) = DailyClientRegistry.captureEnabled()
      val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        systemCallForegroundTypeMask(camera, microphone)
      } else {
        0
      }
      try {
        if (type == 0) {
          startForeground(NOTIFICATION_ID, notification)
        } else {
          startForeground(NOTIFICATION_ID, notification, type)
        }
      } catch (error: Exception) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
      }
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    SystemCallCenter.hangUpFromUi()
    dropForeground()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    if (instance === this) {
      instance = null
    }
    stopForeground(STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }

  private fun dropForeground() {
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun notification(): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      manager.getNotificationChannel(CHANNEL_ID) == null
    ) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Call", NotificationManager.IMPORTANCE_DEFAULT),
      )
    }
    val person = Person.Builder().setName(SystemCallCenter.pendingHandle).setImportant(true).build()
    val end = PendingIntent.getService(
      this,
      1,
      Intent(this, TelecomCallService::class.java).setAction(ACTION_END),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val answer = PendingIntent.getService(
      this,
      3,
      Intent(this, TelecomCallService::class.java).setAction(ACTION_ANSWER),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val style = if (SystemCallCenter.pendingIncoming) {
      NotificationCompat.CallStyle.forIncomingCall(person, end, answer)
    } else {
      NotificationCompat.CallStyle.forOngoingCall(person, end)
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val content = launch?.let {
      PendingIntent.getActivity(this, 2, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_daily_videocam_24dp)
      .setContentTitle(SystemCallCenter.pendingHandle)
      .setContentText(RuntimeConfig.notification.text)
      .setContentIntent(content)
      .setStyle(style)
      .setOngoing(true)
      .build()
  }

  companion object {
    private const val CHANNEL_ID = "daily-system-call"
    private const val NOTIFICATION_ID = 42
    const val ACTION_END = "com.daily.reactlibrary.END_SYSTEM_CALL"
    const val ACTION_ANSWER = "com.daily.reactlibrary.ANSWER_SYSTEM_CALL"
    private var instance: TelecomCallService? = null

    fun updateForeground() {
      instance?.promote()
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, TelecomCallService::class.java))
    }
  }
}
