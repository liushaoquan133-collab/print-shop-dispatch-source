package asia.ygkldaq.rider;

public final class UpdatePolicyTest {
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args) {
        check(UpdatePolicy.newer(8,7),"Higher version should prompt");
        check(!UpdatePolicy.newer(7,7)&&!UpdatePolicy.newer(6,7)&&!UpdatePolicy.newer(0,7),"No equal, old or invalid version");
        check(UpdatePolicy.safeDownload("https://ygkldaq.asia/downloads/rider/rider-v0.7.0.apk"),"Official release URL");
        String[] denied={"http://ygkldaq.asia/downloads/rider/rider-v0.7.0.apk","https://evil.test/downloads/rider/rider-v0.7.0.apk","https://ygkldaq.asia.evil.test/downloads/rider/rider-v0.7.0.apk","https://user@ygkldaq.asia/downloads/rider/rider-v0.7.0.apk","https://ygkldaq.asia:8888/downloads/rider/rider-v0.7.0.apk","https://ygkldaq.asia/downloads/rider/../rider-v0.7.0.apk","https://ygkldaq.asia/downloads/rider/rider-v0.7.0.apk?redirect=evil",null};
        for(String url:denied)check(!UpdatePolicy.safeDownload(url),"Reject untrusted URL "+url);
        long now=10000000;
        check(UpdatePolicy.checkDue(false,0,now),"First automatic check");
        check(!UpdatePolicy.checkDue(false,now-60000,now),"Resume does not spam network");
        check(UpdatePolicy.checkDue(true,now,now),"Manual check bypasses cooldown");
        check(UpdatePolicy.checkDue(false,now+1000,now),"Clock correction must not block indefinitely");
        check(!UpdatePolicy.promptDue(8,8,now+1000,now),"Dismissed version waits");
        check(UpdatePolicy.promptDue(9,8,now+1000,now),"Newer release bypasses previous dismissal");
        System.out.println("PASS: version comparison, trusted APK URL, automatic/manual cooldown and dismissal policy");
    }
}
