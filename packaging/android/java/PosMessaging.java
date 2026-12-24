package com.myownresto.mobile;

import android.app.*;
import android.content.*;
import android.os.Build;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import java.util.UUID;

public final class PosMessaging extends FirebaseMessagingService {
    static final String CHANNEL = "pos_orders";
    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("alerts", MODE_PRIVATE);
    }
    static String endpoint(Context c) {
        String id = prefs(c).getString("device", null);
        if (id == null) {
            id = UUID.randomUUID().toString();
            prefs(c).edit().putString("device",id).apply();
        }
        return "https://android.invalid/" + id;
    }
    static void channel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Orders & kitchen", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("New orders and kitchen ticket updates for your role");
            c.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }
    static boolean enabled(Context c) {
        NotificationManager m=c.getSystemService(NotificationManager.class);
        return m.areNotificationsEnabled() && (Build.VERSION.SDK_INT<26 ||
            m.getNotificationChannel(CHANNEL).getImportance()!=NotificationManager.IMPORTANCE_NONE);
    }
    static synchronized void bind(Context c, String scope) {
        if (!scope.equals(prefs(c).getString("scope",""))) {
            c.getSystemService(NotificationManager.class).cancelAll();
            prefs(c).edit().putString("scope",scope).apply();
        }
    }
    @Override public void onNewToken(String token) {
        // No credentials in this service. The signed-in workspace reconciles the new token.
        sendBroadcast(new Intent(getPackageName()+".TOKEN_CHANGED").setPackage(getPackageName()));
    }
    @Override public void onMessageReceived(RemoteMessage msg) {
        synchronized (PosMessaging.class) {
            channel(this);
            Map<String,String> data = msg.getData();
            String scope=prefs(this).getString("scope","");
            if (scope.isEmpty() || !scope.equals(data.get("scope")) || !enabled(this)) return;
            String id=data.get("id"), title=data.get("title"), body=data.get("body");
            if(id==null || title==null || body==null)return;
            Intent open=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent action=PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);
            Notification alert=b.setSmallIcon(R.drawable.alert).setColor(0xff103b31).setContentTitle(title)
                .setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(action)
                .setPriority(Notification.PRIORITY_HIGH).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setOnlyAlertOnce(true).setAutoCancel(true).build();
            getSystemService(NotificationManager.class).notify(id,1,alert);
        }
    }
}
