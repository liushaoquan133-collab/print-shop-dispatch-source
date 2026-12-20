package asia.ygkldaq.rider;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

final class DutyClient {
    static final class Rejected extends IOException {
        final int code;
        Rejected(int code) {super("Duty HTTP "+code);this.code=code;}
    }
    static void report(String token,String session,String event) throws Exception {
        HttpURLConnection connection=(HttpURLConnection)new URL(MainActivity.BASE+"/api/rider/duty").openConnection();
        try {
            connection.setRequestMethod("POST");connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(5000);connection.setReadTimeout(5000);connection.setUseCaches(false);
            connection.setRequestProperty("Authorization","Bearer "+token);connection.setRequestProperty("Content-Type","application/json");
            byte[] body=new JSONObject().put("event",event).put("sessionId",session).toString().getBytes(StandardCharsets.UTF_8);
            connection.setDoOutput(true);connection.setFixedLengthStreamingMode(body.length);
            try(OutputStream out=connection.getOutputStream()){out.write(body);}
            int code=connection.getResponseCode();
            if(code!=200)throw new Rejected(code);
            try(InputStream in=connection.getInputStream()){byte[] buffer=new byte[1024];while(in.read(buffer)!=-1){}}
        } finally {connection.disconnect();}
    }
}
