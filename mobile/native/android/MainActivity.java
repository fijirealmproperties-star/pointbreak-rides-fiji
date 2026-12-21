package fj.pointbreak.rides;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RideMeterPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
