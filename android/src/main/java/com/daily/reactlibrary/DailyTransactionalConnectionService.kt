package com.daily.reactlibrary

import android.os.Build
import android.telecom.ConnectionService
import androidx.annotation.RequiresApi

/** Identity for the transactional PhoneAccount. Telecom does not bind this for addCall. */
@RequiresApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
class DailyTransactionalConnectionService : ConnectionService()
