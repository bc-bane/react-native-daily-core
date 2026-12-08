package com.daily.reactlibrary;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

// In addition to showing a notification, this helps keep the app alive in the background when
// there's an ongoing meeting.
public class DailyOngoingMeetingForegroundService extends Service {

    private static final String TAG = DailyOngoingMeetingForegroundService.class.getName();
    private static final String NOTIFICATION_CHANNEL_ID = "dailyOngoingMeetingNotificationChannel";
    private static final int NOTIFICATION_ID = 1;
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_SUBTITLE = "subtitle";
    private static final String EXTRA_ICON_NAME = "icon_name";
    private static final String EXTRA_TYPE = "foreground_type";

    public static Class<? extends Activity> activityClassToOpenFromNotification;

    public static void start(Class<? extends Activity> activityClass, String title, String subtitle, String iconName, int foregroundType, Context context) {
        activityClassToOpenFromNotification = activityClass;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            createNotificationChannel(context);
        }
        Intent intent = new Intent(context, DailyOngoingMeetingForegroundService.class);
        intent.putExtra(EXTRA_TITLE, title);
        intent.putExtra(EXTRA_SUBTITLE, subtitle);
        intent.putExtra(EXTRA_ICON_NAME, iconName);
        intent.putExtra(EXTRA_TYPE, foregroundType);
        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (SecurityException | IllegalStateException e) {
            // IllegalStateException covers ForegroundServiceStartNotAllowedException (Android 12+),
            // thrown when the app is in the background.
            Log.e(TAG, "Failed to start foreground service", e);
            DailyClientRegistry.INSTANCE.onBackgroundServiceFailed(e.getMessage());
        }
    }

    public static void stop(Context context) {
        Intent intent = new Intent(context, DailyOngoingMeetingForegroundService.class);
        context.stopService(intent);
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String title = intent.getStringExtra(EXTRA_TITLE);
        if (title == null) {
            title = "In a call";
        }
        String subtitle = intent.getStringExtra(EXTRA_SUBTITLE);
        if (subtitle == null) {
            subtitle = "You're in a call. Tap to open it.";
        }
        int icon = R.drawable.ic_daily_videocam_24dp;
        String iconName = intent.getStringExtra(EXTRA_ICON_NAME);
        if (iconName != null && !iconName.equals("ic_daily_videocam_24dp")) {
            int resolved = getResources().getIdentifier(iconName, "drawable", getPackageName());
            if (resolved != 0) {
                icon = resolved;
            }
        }

        PendingIntent pendingIntent = null;
        if (activityClassToOpenFromNotification != null) {
            Intent notificationIntent = new Intent(this, activityClassToOpenFromNotification);
            notificationIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            pendingIntent = PendingIntent.getActivity(
                    this,
                    0,
                    notificationIntent,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        }

        Notification notification = new NotificationCompat.Builder(this, NOTIFICATION_CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(subtitle)
                .setSmallIcon(icon)
                .setContentIntent(pendingIntent)
                .setAutoCancel(false)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setOngoing(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .build();

        int foregroundType = intent.getIntExtra(EXTRA_TYPE, 0);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && foregroundType != 0) {
                startForeground(NOTIFICATION_ID, notification, foregroundType);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (SecurityException | IllegalStateException e) {
            Log.e(TAG, "Failed to promote service to foreground", e);
            DailyClientRegistry.INSTANCE.onBackgroundServiceFailed(e.getMessage());
            stopSelf();
        }

        return START_NOT_STICKY;
    }

    // This is safe to call multiple times. It will no-op if the channel already exists.
    @RequiresApi(Build.VERSION_CODES.O)
    private static void createNotificationChannel(Context context) {
        NotificationChannel serviceChannel = new NotificationChannel(
                NOTIFICATION_CHANNEL_ID,
                "Daily Ongoing Meeting Notification Channel",
                NotificationManager.IMPORTANCE_DEFAULT);
        serviceChannel.setShowBadge(false);
        serviceChannel.enableLights(false);
        serviceChannel.setVibrationPattern(new long[]{0});
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(serviceChannel);
    }
}
