package com.squadvoice.app;

import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.telecom.ConnectionRequest;
import android.telecom.PhoneAccount;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import androidx.annotation.ChecksSdkIntAtLeast;
import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;

/**
 * Optional ("Telefon araması gibi davran"): registers the SquadVoice call with Android's
 * Telecom as a self-managed call. Off by default because Telecom then takes audio focus,
 * which pauses YouTube/music next to the call. Never throws: joining voice must not fail
 * because of this.
 */
public final class TelecomCallManager {
    private static final String ACCOUNT_ID = "squadvoice";
    private static final String EXTRA_LABEL = "com.squadvoice.app.CALL_LABEL";

    // Only ever set on API 26+ (createConnection)
    @Nullable private static SquadCallConnection current;
    @Nullable private static CallStateMachine pending;
    private static SquadCallConnection.EventSink sink = VoiceCallPlugin::dispatchNotificationAction;

    private TelecomCallManager() {}

    @ChecksSdkIntAtLeast(api = Build.VERSION_CODES.O)
    public static boolean isSupported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O;
    }

    /** For instrumented tests: where hold/resume/hangup events go. */
    public static synchronized void setEventSink(SquadCallConnection.EventSink next) {
        sink = next;
    }

    @Nullable
    public static synchronized SquadCallConnection getCurrent() {
        return current;
    }

    public static PhoneAccountHandle accountHandle(Context ctx) {
        return new PhoneAccountHandle(new ComponentName(ctx, SquadCallConnectionService.class), ACCOUNT_ID);
    }

    /** Places the self-managed call. Returns false if not possible here (old Android, busy). */
    public static synchronized boolean startCall(Context ctx, String label) {
        if (!isSupported() || ctx == null) return false;
        if (current != null || pending != null) return true;
        try {
            TelecomManager telecom = (TelecomManager) ctx.getSystemService(Context.TELECOM_SERVICE);
            if (telecom == null) return false;
            PhoneAccountHandle handle = accountHandle(ctx);
            PhoneAccount account = PhoneAccount.builder(handle, "SquadVoice")
                .setCapabilities(PhoneAccount.CAPABILITY_SELF_MANAGED)
                .build();
            telecom.registerPhoneAccount(account);
            if (!telecom.isOutgoingCallPermitted(handle)) return false;

            CallStateMachine machine = new CallStateMachine();
            machine.start();
            pending = machine;

            Bundle outgoing = new Bundle();
            outgoing.putString(EXTRA_LABEL, label == null ? "SquadVoice" : label);
            Bundle extras = new Bundle();
            extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle);
            extras.putBundle(TelecomManager.EXTRA_OUTGOING_CALL_EXTRAS, outgoing);
            telecom.placeCall(Uri.fromParts(PhoneAccount.SCHEME_SIP, ACCOUNT_ID, null), extras);
            return true;
        } catch (SecurityException | IllegalArgumentException | UnsupportedOperationException e) {
            pending = null;
            return false;
        }
    }

    /** The app left the voice room. */
    public static synchronized void endCall() {
        pending = null;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        SquadCallConnection c = current;
        current = null;
        if (c != null) c.endFromApp();
    }

    @RequiresApi(api = Build.VERSION_CODES.O)
    static synchronized SquadCallConnection createConnection(ConnectionRequest request) {
        CallStateMachine machine = pending != null ? pending : new CallStateMachine();
        if (pending == null) machine.start();
        pending = null;
        SquadCallConnection connection = new SquadCallConnection(machine, sink);
        Bundle extras = request == null ? null : request.getExtras();
        Bundle outgoing = extras == null ? null : extras.getBundle(TelecomManager.EXTRA_OUTGOING_CALL_EXTRAS);
        String label = outgoing == null ? null : outgoing.getString(EXTRA_LABEL);
        if (label == null && extras != null) label = extras.getString(EXTRA_LABEL);
        connection.setAddress(Uri.fromParts(PhoneAccount.SCHEME_SIP, ACCOUNT_ID, null), TelecomManager.PRESENTATION_ALLOWED);
        connection.setCallerDisplayName(label == null ? "SquadVoice" : label, TelecomManager.PRESENTATION_ALLOWED);
        // Telecom marks a new outgoing call DIALING right after it gets the connection, so
        // going active inside this method is overwritten. Go active once Telecom has it.
        connection.setDialing();
        current = connection;
        new Handler(Looper.getMainLooper()).post(() -> {
            synchronized (TelecomCallManager.class) {
                if (current == connection && connection.getMachine().getState() == CallStateMachine.State.CONNECTING) {
                    connection.markActive();
                }
            }
        });
        return connection;
    }

    /** The user tapped "Görüşmeye dön" after a phone call. */
    public static synchronized boolean resumeHeldCall() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        SquadCallConnection c = current;
        return c != null && c.resumeByUser();
    }

    static synchronized void onCreateFailed() {
        pending = null;
    }

    static synchronized void forget(SquadCallConnection connection) {
        if (current == connection) current = null;
    }
}
