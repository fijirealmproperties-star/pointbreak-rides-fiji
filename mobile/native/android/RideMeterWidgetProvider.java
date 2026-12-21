package fj.pointbreak.rides;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

public class RideMeterWidgetProvider extends AppWidgetProvider {
    private static final String PREFS = "ride_meter_widget";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            manager.updateAppWidget(appWidgetId, createViews(context));
        }
    }

    static void saveSnapshot(
        Context context,
        String role,
        String status,
        String fare,
        String waiting,
        String distance,
        String elapsed
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        boolean wasActive = prefs.getBoolean("active", false);
        long lastWidgetUpdate = prefs.getLong("last_widget_update", 0);
        SharedPreferences.Editor edit = prefs.edit()
            .putBoolean("active", true)
            .putString("role", role)
            .putString("status", status)
            .putString("fare", fare)
            .putString("waiting", waiting)
            .putString("distance", distance)
            .putString("elapsed", elapsed);
        boolean refresh = !wasActive || now - lastWidgetUpdate >= 30000;
        if (refresh) edit.putLong("last_widget_update", now);
        edit.apply();
        if (refresh) refreshWidgets(context);
    }

    static void clearSnapshot(Context context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .clear()
            .putBoolean("active", false)
            .apply();
        refreshWidgets(context);
    }

    static PendingIntent openAppIntent(Context context) {
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return null;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context, 31098, launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static void refreshWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName widget = new ComponentName(context, RideMeterWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(widget);
        if (ids.length == 0) return;
        RemoteViews views = createViews(context);
        for (int id : ids) manager.updateAppWidget(id, views);
    }

    private static RemoteViews createViews(Context context) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.ride_meter_widget);
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean active = prefs.getBoolean("active", false);

        views.setTextViewText(R.id.widget_title, active
            ? capitalize(prefs.getString("role", "rider")) + " trip meter"
            : "Vitify Rides meter");
        views.setTextViewText(R.id.widget_fare, active
            ? prefs.getString("fare", "FJ$--")
            : "No active trip");
        views.setTextViewText(R.id.widget_waiting, active
            ? "Waiting " + prefs.getString("waiting", "--:--")
            : "Open Vitify Rides to see a live trip");
        views.setTextViewText(R.id.widget_details, active
            ? prefs.getString("distance", "-- km") + " travelled  ·  " + prefs.getString("elapsed", "--")
            : "Live fare and waiting time appear during a trip");
        PendingIntent openApp = openAppIntent(context);
        if (openApp != null) views.setOnClickPendingIntent(R.id.widget_root, openApp);
        return views;
    }

    private static String capitalize(String value) {
        if (value == null || value.isEmpty()) return "Ride";
        return Character.toUpperCase(value.charAt(0)) + value.substring(1);
    }
}
