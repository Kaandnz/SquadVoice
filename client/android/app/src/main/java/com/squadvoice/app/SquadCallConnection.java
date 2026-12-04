package com.squadvoice.app;

import android.os.Build;
import android.telecom.Connection;
import android.telecom.DisconnectCause;
import androidx.annotation.RequiresApi;

/**
 * The SquadVoice call as a self-managed Telecom connection. Android puts it on hold when a
 * phone call comes in and resumes it afterwards; we tell the web app so it can show that and
 * bring the mic and playback back. A headset hang-up button ends it ("hangup").
 */
@RequiresApi(api = Build.VERSION_CODES.O)
public class SquadCallConnection extends Connection {
    public interface EventSink {
        void send(String eventName);
    }

    private final CallStateMachine machine;
    private final EventSink sink;

    public SquadCallConnection(CallStateMachine machine, EventSink sink) {
        this.machine = machine;
        this.sink = sink;
        setConnectionProperties(PROPERTY_SELF_MANAGED);
        setConnectionCapabilities(CAPABILITY_HOLD | CAPABILITY_SUPPORT_HOLD | CAPABILITY_MUTE);
        setAudioModeIsVoip(true);
    }

    public CallStateMachine getMachine() {
        return machine;
    }

    void markActive() {
        machine.connected();
        setActive();
    }

    private void emit(String event) {
        if (event == null || sink == null) return;
        try {
            sink.send(event);
        } catch (Exception ignored) {
            // The web app may be gone; Telecom state is still kept right
        }
    }

    @Override
    public void onHold() {
        String event = machine.hold();
        if (event != null) {
            setOnHold();
            emit(event);
        }
    }

    @Override
    public void onUnhold() {
        String event = machine.unhold();
        if (event != null) {
            setActive();
            emit(event);
        }
    }

    /**
     * "Görüşmeye dön": Telecom does not give the line back to another app's held call when
     * the phone call ends, and we can't tell when it has ended without READ_PHONE_STATE.
     * Going active while a phone call is still on would hold that call, so only the user
     * decides. Returns whether the call was on hold.
     */
    boolean resumeByUser() {
        String event = machine.unhold();
        if (event == null) return false;
        setActive();
        emit(event);
        return true;
    }

    @Override
    public void onDisconnect() {
        endFromSystem();
    }

    @Override
    public void onAbort() {
        endFromSystem();
    }

    private void endFromSystem() {
        String event = machine.systemDisconnect();
        setDisconnected(new DisconnectCause(DisconnectCause.LOCAL));
        destroy();
        TelecomCallManager.forget(this);
        emit(event);
    }

    /** The app left the room: end quietly. */
    void endFromApp() {
        machine.appEnded();
        setDisconnected(new DisconnectCause(DisconnectCause.LOCAL));
        destroy();
    }
}
