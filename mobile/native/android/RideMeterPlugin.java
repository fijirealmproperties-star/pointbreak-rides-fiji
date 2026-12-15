package fj.pointbreak.rides;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Locale;

@CapacitorPlugin(
    name = "RideMeter",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class RideMeterPlugin extends Plugin {
    static final String PREFERENCES = "vitify_ride_meter";
    private static final String CHANNEL_ID = "active_ride_meter";
    private static final int NOTIFICATION_ID = 384101;
    private static final long WIDGET_REFRESH_INTERVAL_MS = 10000;

    @PluginMethod
    public void start(PluginCall call) {
        saveSnapshot(call);
        if (!hasRequiredPermissions()) {
            requestAllPermissions(call, "handleStartPermission");
            return;
        }
        showNotification(call);
    }

    @PermissionCallback
    private void handleStartPermission(PluginCall call) {
        if (!hasRequiredPermissions()) {
            call.reject("Allow notifications to show the live ride meter.");
            return;
        }
        showNotification(call);
    }

    @PluginMethod
    public void update(PluginCall call) {
        saveSnapshot(call);
        if (!canPostNotifications()) {
            JSObject result = new JSObject();
            result.put("displayed", false);
            call.resolve(result);
            return;
        }
        showNotification(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(NOTIFICATION_ID);
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
            .edit()
            .putBoolean("active", false)
            .apply();
        RideMeterWidgetProvider.refresh(context);
        call.resolve();
    }

    private void saveSnapshot(PluginCall call) {
        String role = call.getString("role");
        Double fare = call.getDouble("fare");
        Double distanceKm = call.getDouble("distanceKm");
        Double elapsedSeconds = call.getDouble("elapsedSeconds");
        String status = call.getString("status");

        double safeFare = fare == null || !Double.isFinite(fare) ? 0 : Math.max(0, fare);
        double safeDistance = distanceKm == null || !Double.isFinite(distanceKm) ? 0 : Math.max(0, distanceKm);
        long safeElapsed = elapsedSeconds == null || !Double.isFinite(elapsedSeconds)
            ? 0
            : Math.max(0, (long) Math.floor(elapsedSeconds));
        String safeRole = role == null || role.trim().isEmpty() ? "Ride" : role.trim();
        String safeStatus = status == null || status.trim().isEmpty() ? "Trip in progress" : status.trim();

        Context context = getContext();
        android.content.SharedPreferences values = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        boolean wasActive = values.getBoolean("active", false);
        long now = System.currentTimeMillis();
        values
            .edit()
            .putBoolean("active", true)
            .putString("title", safeRole + " - Live meter")
            .putString("status", safeStatus)
            .putString("fare", String.format(Locale.US, "FJ$ %.2f", safeFare))
            .putString("distance", String.format(Locale.US, "%.2f km", safeDistance))
            .putString("elapsed", formatElapsed(safeElapsed))
            .putLong("startedAt", now - safeElapsed * 1000)
            .apply();
        long lastWidgetRefresh = values.getLong("lastWidgetRefreshAt", 0);
        if (!wasActive || now - lastWidgetRefresh >= WIDGET_REFRESH_INTERVAL_MS) {
            values.edit().putLong("lastWidgetRefreshAt", now).apply();
            RideMeterWidgetProvider.refresh(context);
        }
    }

    private void showNotification(PluginCall call) {
        Context context = getContext();
        if (!canPostNotifications()) {
            call.reject("Notifications are disabled for Vitify Rides. Enable them to show the live ride meter.");
            return;
        }

        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) {
            call.reject("Android could not access the notification service.");
            return;
        }
        createNotificationChannel(manager);

        android.content.SharedPreferences values = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        String title = values.getString("title", "Vitify Ride Meter");
        String status = values.getString("status", "Trip in progress");
        String fare = values.getString("fare", "FJ$ 0.00");
        String distance = values.getString("distance", "0.00 km");
        String elapsed = values.getString("elapsed", "00:00");
        long startedAt = values.getLong("startedAt", System.currentTimeMillis());
        String summary = fare + "  |  " + distance + "  |  " + elapsed;
        String details = status + "\nFare: " + fare + "\nDistance: " + distance + "\nElapsed: " + elapsed;

        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        PendingIntent contentIntent = launchIntent == null ? null : PendingIntent.getActivity(
            context,
            384101,
            launchIntent,
            pendingIntentFlags()
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(context, CHANNEL_ID)
            : new Notification.Builder(context);
        builder
            .setSmallIcon(R.drawable.ic_stat_ride_meter)
            .setColor(Color.rgb(12, 125, 153))
            .setContentTitle(title)
            .setContentText(summary)
            .setStyle(new Notification.BigTextStyle().bigText(details))
            .setSubText(status)
            .setWhen(startedAt)
            .setUsesChronometer(true)
            .setShowWhen(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setAutoCancel(false);
        if (contentIntent != null) builder.setContentIntent(contentIntent);

        manager.notify(NOTIFICATION_ID, builder.build());
        JSObject result = new JSObject();
        result.put("displayed", true);
        call.resolve(result);
    }

    private static int pendingIntentFlags() {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return flags;
    }

    private void createNotificationChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Active ride meter",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Shows the live fare and trip details while a meter is running.");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.enableVibration(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    private boolean canPostNotifications() {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            return manager != null && manager.areNotificationsEnabled();
        }
        return true;
    }

    private static String formatElapsed(long seconds) {
        return String.format(Locale.US, "%02d:%02d", seconds / 60, seconds % 60);
    }
}
