package com.squadvoice.app;

/**
 * State of the SquadVoice call as Android's Telecom sees it. Pure Java so it can be unit
 * tested on the JVM. Each transition returns the event to send to the web app, or null.
 *
 *   IDLE/ENDED --start--> CONNECTING --connected--> ACTIVE <--hold/unhold--> HELD
 *   any live state --systemDisconnect--> ENDED (tells the app to leave: "hangup")
 *   any state --appEnded--> ENDED (the app left on its own: no event)
 */
public final class CallStateMachine {
    public enum State { IDLE, CONNECTING, ACTIVE, HELD, ENDED }

    public static final String EVENT_HOLD = "callHold";
    public static final String EVENT_RESUME = "callResume";
    public static final String EVENT_HANGUP = "hangup";

    private State state = State.IDLE;

    public synchronized State getState() {
        return state;
    }

    public synchronized boolean start() {
        if (state != State.IDLE && state != State.ENDED) return false;
        state = State.CONNECTING;
        return true;
    }

    public synchronized void connected() {
        if (state == State.CONNECTING) state = State.ACTIVE;
    }

    /** A phone call (or another call app) took over: the SquadVoice call goes on hold. */
    public synchronized String hold() {
        if (state != State.ACTIVE) return null;
        state = State.HELD;
        return EVENT_HOLD;
    }

    public synchronized String unhold() {
        if (state != State.HELD) return null;
        state = State.ACTIVE;
        return EVENT_RESUME;
    }

    /** Ended from outside the app (headset hang-up button, system UI). */
    public synchronized String systemDisconnect() {
        if (state != State.CONNECTING && state != State.ACTIVE && state != State.HELD) return null;
        state = State.ENDED;
        return EVENT_HANGUP;
    }

    /** The app left the voice room itself; nothing to tell it. */
    public synchronized void appEnded() {
        state = State.ENDED;
    }

    public synchronized boolean isLive() {
        return state == State.CONNECTING || state == State.ACTIVE || state == State.HELD;
    }
}
