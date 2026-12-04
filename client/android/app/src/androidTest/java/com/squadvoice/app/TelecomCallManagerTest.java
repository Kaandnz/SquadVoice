package com.squadvoice.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.UiAutomation;
import android.content.Context;
import android.os.ParcelFileDescriptor;
import android.telecom.Connection;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.BufferedReader;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Runs on a device/emulator: the real Telecom framework places and holds our call. */
@RunWith(AndroidJUnit4.class)
public class TelecomCallManagerTest {
    private final List<String> events = new CopyOnWriteArrayList<>();
    private Context ctx;

    @Before
    public void setUp() {
        ctx = InstrumentationRegistry.getInstrumentation().getTargetContext();
        events.clear();
        TelecomCallManager.setEventSink(events::add);
        TelecomCallManager.endCall();
    }

    @After
    public void tearDown() {
        TelecomCallManager.endCall();
        TelecomCallManager.setEventSink(VoiceCallPlugin::dispatchNotificationAction);
    }

    private SquadCallConnection waitForConnection() throws InterruptedException {
        for (int i = 0; i < 100; i++) {
            SquadCallConnection c = TelecomCallManager.getCurrent();
            if (c != null && c.getState() == Connection.STATE_ACTIVE) return c;
            Thread.sleep(100);
        }
        return TelecomCallManager.getCurrent();
    }

    private static String shell(String command) throws Exception {
        UiAutomation ui = InstrumentationRegistry.getInstrumentation().getUiAutomation();
        ParcelFileDescriptor pfd = ui.executeShellCommand(command);
        StringBuilder out = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(pfd.getFileDescriptor())))) {
            String line;
            while ((line = r.readLine()) != null) out.append(line).append('\n');
        }
        return out.toString();
    }

    /** Our latest call as Telecom itself logs it: ACTIVE, DIALING, ON_HOLD, DISCONNECTED or null. */
    private static String telecomState() throws Exception {
        String dump = shell("dumpsys telecom");
        String[] blocks = dump.split("\n(?=\\s*(?:SelfMgd )?CallTC@)");
        String last = null;
        for (String b : blocks) {
            if (b.trim().startsWith("SelfMgd CallTC@") && b.contains("com.squadvoice.app")) last = b;
        }
        if (last == null) return null;
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile(" - (SET_ACTIVE|SET_DIALING|SET_HOLD|SET_DISCONNECTED|DESTROYED)\\b")
            .matcher(last);
        String state = null;
        while (m.find()) state = m.group(1);
        if (state == null) return "NEW";
        if ("DESTROYED".equals(state)) return "DISCONNECTED";
        if ("SET_HOLD".equals(state)) return "ON_HOLD";
        return state.replace("SET_", "");
    }

    private static String waitForTelecomState(String want) throws Exception {
        String state = null;
        for (int i = 0; i < 50; i++) {
            state = telecomState();
            if (want.equals(state)) return state;
            Thread.sleep(100);
        }
        return state;
    }

    @Test
    public void callIsRegisteredWithTelecomAndSurvivesAPhoneCallHold() throws Exception {
        assertTrue(TelecomCallManager.isSupported());
        assertTrue("placing the call", TelecomCallManager.startCall(ctx, "Oyun Odası"));
        SquadCallConnection c = waitForConnection();
        assertNotNull("Telecom created our connection", c);
        assertEquals(Connection.STATE_ACTIVE, c.getState());
        assertEquals(CallStateMachine.State.ACTIVE, c.getMachine().getState());
        assertEquals("Oyun Odası", c.getCallerDisplayName());

        // Telecom itself must see the call ACTIVE (it used to be left DIALING)
        assertEquals("ACTIVE", waitForTelecomState("ACTIVE"));

        // An incoming phone call: Telecom holds us, then gives the line back
        c.onHold();
        assertEquals(Connection.STATE_HOLDING, c.getState());
        assertEquals("ON_HOLD", waitForTelecomState("ON_HOLD"));
        c.onUnhold();
        assertEquals(Connection.STATE_ACTIVE, c.getState());
        assertEquals("ACTIVE", waitForTelecomState("ACTIVE"));
        assertEquals(List.of(CallStateMachine.EVENT_HOLD, CallStateMachine.EVENT_RESUME), events);

        // Headset hang-up button: the app is told to leave, the connection is gone
        c.onDisconnect();
        assertEquals(Connection.STATE_DISCONNECTED, c.getState());
        assertEquals(CallStateMachine.EVENT_HANGUP, events.get(events.size() - 1));
        assertNull(TelecomCallManager.getCurrent());
    }

    @Test
    public void staysOnHoldUntilTheUserResumes() throws Exception {
        assertTrue(TelecomCallManager.startCall(ctx, "Oyun Odası"));
        SquadCallConnection c = waitForConnection();
        assertNotNull(c);
        assertEquals("ACTIVE", waitForTelecomState("ACTIVE"));
        c.onHold();
        assertEquals("ON_HOLD", waitForTelecomState("ON_HOLD"));
        // Nothing takes the line back on its own (it could hold the user's phone call)
        Thread.sleep(3000);
        assertEquals(Connection.STATE_HOLDING, c.getState());
        assertEquals("ON_HOLD", telecomState());
        // "Görüşmeye dön"
        assertTrue(TelecomCallManager.resumeHeldCall());
        assertEquals(Connection.STATE_ACTIVE, c.getState());
        assertEquals("ACTIVE", waitForTelecomState("ACTIVE"));
        assertFalse("nothing to resume twice", TelecomCallManager.resumeHeldCall());
        assertEquals(List.of(CallStateMachine.EVENT_HOLD, CallStateMachine.EVENT_RESUME), events);
    }

    @Test
    public void leavingTheRoomEndsTheCallQuietly() throws Exception {
        assertTrue(TelecomCallManager.startCall(ctx, "AFK"));
        SquadCallConnection c = waitForConnection();
        assertNotNull(c);
        TelecomCallManager.endCall();
        assertEquals(Connection.STATE_DISCONNECTED, c.getState());
        assertEquals("DISCONNECTED", waitForTelecomState("DISCONNECTED"));
        assertTrue("no events when the app itself left", events.isEmpty());
        assertNull(TelecomCallManager.getCurrent());
        // A new call can be placed right after
        assertTrue(TelecomCallManager.startCall(ctx, "Oyun Odası"));
        assertNotNull(waitForConnection());
    }
}
