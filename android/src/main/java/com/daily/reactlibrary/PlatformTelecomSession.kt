package com.daily.reactlibrary

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.OutcomeReceiver
import android.telecom.CallAttributes
import android.telecom.CallControl
import android.telecom.CallControlCallback
import android.telecom.CallEndpoint
import android.telecom.CallEventCallback
import android.telecom.CallException
import android.telecom.DisconnectCause
import android.telecom.PhoneAccount
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import androidx.annotation.RequiresApi
import java.util.concurrent.Executor
import java.util.function.Consumer

@RequiresApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
internal object PlatformTelecomSession {
  interface Callbacks {
    fun onAdded(incoming: Boolean)
    fun onAddFailed(message: String)
    fun onAnswered()
    fun onDisconnected()
    fun onSetActive()
    fun onSetInactive()
    fun onMuteChanged(muted: Boolean)
    fun onEndpointChanged(deviceId: String)
    fun onEnded()
  }

  private const val ACCOUNT_ID = "daily-call"

  private var control: CallControl? = null
  private var endpoints: List<CallEndpoint> = emptyList()
  private var callbacks: Callbacks? = null
  private var executor: Executor? = null
  private var ended = false
  private var session = 0

  fun hasControl(): Boolean = control != null

  fun start(
    context: Context,
    incoming: Boolean,
    video: Boolean,
    displayName: String,
    address: Uri,
    callbacks: Callbacks,
  ) {
    this.callbacks = callbacks
    ended = false
    val current = ++session
    val telecom = context.getSystemService(TelecomManager::class.java)
    val exec = context.mainExecutor
    executor = exec
    val handle = PhoneAccountHandle(
      ComponentName(context, DailyTransactionalConnectionService::class.java),
      ACCOUNT_ID,
    )
    var capabilities = PhoneAccount.CAPABILITY_SELF_MANAGED or
      PhoneAccount.CAPABILITY_SUPPORTS_TRANSACTIONAL_OPERATIONS
    if (video) {
      capabilities = capabilities or PhoneAccount.CAPABILITY_SUPPORTS_VIDEO_CALLING
    }
    telecom.registerPhoneAccount(
      PhoneAccount.builder(handle, displayName).setCapabilities(capabilities).build(),
    )
    val direction = if (incoming) CallAttributes.DIRECTION_INCOMING else CallAttributes.DIRECTION_OUTGOING
    val callType = if (video) CallAttributes.VIDEO_CALL else CallAttributes.AUDIO_CALL
    var callCapabilities = CallAttributes.SUPPORTS_SET_INACTIVE
    if (video) {
      callCapabilities = callCapabilities or CallAttributes.SUPPORTS_VIDEO_CALLING
    }
    val attributes = CallAttributes.Builder(handle, direction, displayName, address)
      .setCallType(callType)
      .setCallCapabilities(callCapabilities)
      .build()
    telecom.addCall(
      attributes,
      exec,
      object : OutcomeReceiver<CallControl, CallException> {
        override fun onResult(result: CallControl) {
          if (current != session) {
            result.disconnect(DisconnectCause(DisconnectCause.LOCAL), exec, ignore())
            return
          }
          control = result
          callbacks.onAdded(incoming)
        }

        override fun onError(error: CallException) {
          if (current != session) {
            return
          }
          control = null
          callbacks.onAddFailed(error.message ?: "Could not add the system call")
        }
      },
      handshakes(current),
      events(),
    )
  }

  fun answer(video: Boolean) {
    val current = control ?: return
    val exec = executor ?: return
    val callType = if (video) CallAttributes.VIDEO_CALL else CallAttributes.AUDIO_CALL
    current.answer(callType, exec, object : OutcomeReceiver<Void, CallException> {
      override fun onResult(result: Void?) {}

      override fun onError(error: CallException) {}
    })
  }

  fun activate(executor: Executor, done: (String?) -> Unit) {
    val current = control ?: run {
      done("System call could not become active")
      return
    }
    current.setActive(executor, object : OutcomeReceiver<Void, CallException> {
      override fun onResult(result: Void?) {
        done(null)
      }

      override fun onError(error: CallException) {
        done(error.message ?: "System call could not become active")
      }
    })
  }

  fun requestMuted(muted: Boolean) {
    val current = control ?: return
    val exec = executor ?: return
    current.requestMuteState(muted, exec, ignore())
  }

  fun requestEndpoint(deviceId: String, done: () -> Unit) {
    val current = control ?: run {
      done()
      return
    }
    val exec = executor ?: run {
      done()
      return
    }
    val type = endpointType(deviceId)
    val endpoint = endpoints.firstOrNull { it.endpointType == type }
    if (type == null || endpoint == null) {
      done()
      return
    }
    current.requestCallEndpointChange(endpoint, exec, object : OutcomeReceiver<Void, CallException> {
      override fun onResult(result: Void?) {
        done()
      }

      override fun onError(error: CallException) {
        done()
      }
    })
  }

  fun disconnect(code: Int) {
    val current = control ?: run {
      finish(session)
      return
    }
    val exec = executor ?: run {
      finish(session)
      return
    }
    val currentSession = session
    current.disconnect(
      DisconnectCause(transactionalDisconnectCode(code)),
      exec,
      object : OutcomeReceiver<Void, CallException> {
        override fun onResult(result: Void?) {
          finish(currentSession)
        }

        override fun onError(error: CallException) {
          finish(currentSession)
        }
      },
    )
  }

  fun syncDesiredMute(micEnabled: Boolean?) {
    if (micEnabled == null) {
      return
    }
    requestMuted(!micEnabled)
  }

  private fun finish(expected: Int) {
    if (expected != session || ended) {
      return
    }
    ended = true
    control = null
    endpoints = emptyList()
    val listener = callbacks
    callbacks = null
    listener?.onEnded()
  }

  private fun handshakes(current: Int): CallControlCallback {
    return object : CallControlCallback {
      override fun onAnswer(videoState: Int, wasCompleted: Consumer<Boolean>) {
        wasCompleted.accept(true)
        callbacks?.onAnswered()
      }

      override fun onDisconnect(cause: DisconnectCause, wasCompleted: Consumer<Boolean>) {
        wasCompleted.accept(true)
        if (current != session) {
          return
        }
        callbacks?.onDisconnected()
        finish(current)
      }

      override fun onSetActive(wasCompleted: Consumer<Boolean>) {
        wasCompleted.accept(true)
        callbacks?.onSetActive()
      }

      override fun onSetInactive(wasCompleted: Consumer<Boolean>) {
        wasCompleted.accept(true)
        callbacks?.onSetInactive()
      }

      override fun onCallStreamingStarted(wasCompleted: Consumer<Boolean>) {
        wasCompleted.accept(true)
      }
    }
  }

  private fun events(): CallEventCallback {
    return object : CallEventCallback {
      override fun onAvailableCallEndpointsChanged(available: List<CallEndpoint>) {
        endpoints = available
      }

      override fun onCallEndpointChanged(endpoint: CallEndpoint) {
        val device = deviceId(endpoint.endpointType) ?: return
        callbacks?.onEndpointChanged(device)
      }

      override fun onMuteStateChanged(isMuted: Boolean) {
        callbacks?.onMuteChanged(isMuted)
      }

      override fun onCallStreamingFailed(reason: Int) {}

      override fun onEvent(event: String, extras: android.os.Bundle) {}
    }
  }

  private fun ignore(): OutcomeReceiver<Void, CallException> {
    return object : OutcomeReceiver<Void, CallException> {
      override fun onResult(result: Void?) {}

      override fun onError(error: CallException) {}
    }
  }

  private fun endpointType(deviceId: String): Int? {
    return when (deviceId) {
      "speakerphone", "speaker" -> CallEndpoint.TYPE_SPEAKER
      "earpiece" -> CallEndpoint.TYPE_EARPIECE
      "bluetooth" -> CallEndpoint.TYPE_BLUETOOTH
      "wired", "headset" -> CallEndpoint.TYPE_WIRED_HEADSET
      else -> null
    }
  }

  private fun deviceId(type: Int): String? {
    return when (type) {
      CallEndpoint.TYPE_SPEAKER -> "speakerphone"
      CallEndpoint.TYPE_EARPIECE -> "earpiece"
      CallEndpoint.TYPE_BLUETOOTH -> "bluetooth"
      CallEndpoint.TYPE_WIRED_HEADSET -> "wired"
      else -> null
    }
  }
}
