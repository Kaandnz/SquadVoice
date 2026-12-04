package com.squadvoice.app;

import android.os.Build;
import android.telecom.Connection;
import android.telecom.ConnectionRequest;
import android.telecom.ConnectionService;
import android.telecom.PhoneAccountHandle;
import androidx.annotation.RequiresApi;

/** Telecom asks this service for the connection when TelecomCallManager places the call. */
@RequiresApi(api = Build.VERSION_CODES.O)
public class SquadCallConnectionService extends ConnectionService {
    @Override
    public Connection onCreateOutgoingConnection(
        PhoneAccountHandle connectionManagerPhoneAccount,
        ConnectionRequest request
    ) {
        return TelecomCallManager.createConnection(request);
    }

    @Override
    public void onCreateOutgoingConnectionFailed(
        PhoneAccountHandle connectionManagerPhoneAccount,
        ConnectionRequest request
    ) {
        TelecomCallManager.onCreateFailed();
    }
}
