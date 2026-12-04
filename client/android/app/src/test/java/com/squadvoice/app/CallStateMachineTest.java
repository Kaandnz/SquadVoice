package com.squadvoice.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class CallStateMachineTest {

    @Test
    public void startConnectAndEndFromTheApp() {
        CallStateMachine m = new CallStateMachine();
        assertTrue(m.start());
        assertEquals(CallStateMachine.State.CONNECTING, m.getState());
        m.connected();
        assertEquals(CallStateMachine.State.ACTIVE, m.getState());
        assertTrue(m.isLive());
        m.appEnded();
        assertEquals(CallStateMachine.State.ENDED, m.getState());
        assertFalse(m.isLive());
        // A system disconnect after the app already left must not tell it to leave again
        assertNull(m.systemDisconnect());
    }

    @Test
    public void phoneCallPutsUsOnHoldAndBack() {
        CallStateMachine m = new CallStateMachine();
        m.start();
        m.connected();
        assertEquals(CallStateMachine.EVENT_HOLD, m.hold());
        assertEquals(CallStateMachine.State.HELD, m.getState());
        assertNull("holding twice sends one event", m.hold());
        assertEquals(CallStateMachine.EVENT_RESUME, m.unhold());
        assertEquals(CallStateMachine.State.ACTIVE, m.getState());
        assertNull("resuming twice sends one event", m.unhold());
    }

    @Test
    public void holdOnlyAppliesToAnActiveCall() {
        CallStateMachine m = new CallStateMachine();
        assertNull(m.hold());
        m.start();
        assertNull("not connected yet", m.hold());
        assertEquals(CallStateMachine.State.CONNECTING, m.getState());
    }

    @Test
    public void systemHangUpTellsTheAppOnce() {
        CallStateMachine m = new CallStateMachine();
        m.start();
        m.connected();
        m.hold();
        assertEquals(CallStateMachine.EVENT_HANGUP, m.systemDisconnect());
        assertEquals(CallStateMachine.State.ENDED, m.getState());
        assertNull(m.systemDisconnect());
    }

    @Test
    public void aNewCallCanStartAfterTheLastEnded() {
        CallStateMachine m = new CallStateMachine();
        m.start();
        assertFalse("already live", m.start());
        m.appEnded();
        assertTrue(m.start());
        assertEquals(CallStateMachine.State.CONNECTING, m.getState());
    }
}
