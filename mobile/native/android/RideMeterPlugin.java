package fj.pointbreak.rides;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.graphics.Color;
import android.os.Build;
import android.Manifest;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "RideMeter")
public class RideMeterPlugin extends Plugin {
    private static final String CHANNEL_ID = "active_ride_meter";
    private static final int NOTIFICATION_ID = 31098;

    @PluginMethod
    public void updateRideMeter(PluginCall call) {
        String role = valueOr(call.getString("role"), "rider");
        String status = valueOr(call.getString("status"), "Trip in progress");
        String fare = valueOr(call.getString("fare"), "FJ$--");
        String waiting = valueOr(call.getString("waiting"), "--:--");
        String distance = valueOr(call.getString("distance"), "-- km");
        String elapsed = valueOr(call.getString("elapsed"), "--");

        RideMeterWidgetProvider.saveSnapshot(
            getContext(), role, status, fare, waiting, distance, elapsed
        );
        ensureChannel();

        if (notificationsAllowed()) {
            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(getContext(), CHANNEL_ID)
                : new Notification.Builder(getContext());
            builder.setSmallIcon(R.drawable.ic_stat_vitify)
                .setContentTitle(capitalize(role) + " trip meter")
                .setContentText(fare + "  ·  Wait " + waiting)
                .setStyle(new Notification.BigTextStyle()
                    .bigText(fare + "  ·  Wait " + waiting + "  ·  Distance " + distance + "  ·  Elapsed " + elapsed))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setDefaults(0)
                .setContentIntent(RideMeterWidgetProvider.openAppIntent(getContext()));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                builder.setSubText(status)
                    .setCategory(Notification.CATEGORY_STATUS)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setColor(Color.rgb(2, 38, 110));
            }
            NotificationManager manager = (NotificationManager) getContext()
                .getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.notify(NOTIFICATION_ID, builder.build());
        }

        call.resolve(new JSObject().put("notificationEnabled", notificationsAllowed()));
    }

    @PluginMethod
    public void clearRideMeter(PluginCall call) {
        RideMeterWidgetProvider.clearSnapshot(getContext());
        NotificationManager manager = (NotificationManager) getContext()
            .getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(NOTIFICATION_ID);
        call.resolve();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getContext()
            .getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Active ride meter", NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Live fare, waiting time, and distance for an active ride.");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private boolean notificationsAllowed() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            NotificationManager manager = (NotificationManager) getContext()
                .getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null && !manager.areNotificationsEnabled()) return false;
        }
        return Build.VERSION.SDK_INT < 33 ||
            getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private static String valueOr(String value, String fallback) {
        return value == null || value.trim().isEmpty() ? fallback : value;
    }

    private static String capitalize(String value) {
        if (value == null || value.isEmpty()) return "Ride";
        return Character.toUpperCase(value.charAt(0)) + value.substring(1);
    }
}
