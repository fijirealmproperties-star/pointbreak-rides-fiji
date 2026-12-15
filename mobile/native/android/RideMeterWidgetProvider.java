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
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int widgetId : widgetIds) updateWidget(context, manager, widgetId);
    }

    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] widgetIds = manager.getAppWidgetIds(new ComponentName(context, RideMeterWidgetProvider.class));
        for (int widgetId : widgetIds) updateWidget(context, manager, widgetId);
    }

    private static void updateWidget(Context context, AppWidgetManager manager, int widgetId) {
        SharedPreferences values = context.getSharedPreferences(RideMeterPlugin.PREFERENCES, Context.MODE_PRIVATE);
        boolean active = values.getBoolean("active", false);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.ride_meter_widget);
        views.setTextViewText(R.id.ride_meter_title, "Vitify Ride Meter");
        views.setTextViewText(
            R.id.ride_meter_status,
            active ? values.getString("title", "Live meter") : "Start a trip to see your meter"
        );
        views.setTextViewText(R.id.ride_meter_fare, active ? values.getString("fare", "FJ$ 0.00") : "FJ$ --");
        views.setTextViewText(
            R.id.ride_meter_distance,
            active ? values.getString("distance", "0.00 km") : "-- km"
        );
        views.setTextViewText(
            R.id.ride_meter_elapsed,
            active ? values.getString("elapsed", "00:00") : "--:--"
        );
        views.setTextViewText(
            R.id.ride_meter_footer,
            active ? values.getString("status", "Trip in progress") : "Tap to open Vitify Rides"
        );

        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launchIntent != null) {
            PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                widgetId,
                launchIntent,
                pendingIntentFlags()
            );
            views.setOnClickPendingIntent(R.id.ride_meter_widget, contentIntent);
        }
        manager.updateAppWidget(widgetId, views);
    }

    private static int pendingIntentFlags() {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return flags;
    }
}
