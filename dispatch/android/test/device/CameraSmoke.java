package asia.ygkldaq.rider.smoke;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.util.concurrent.atomic.AtomicBoolean;

/** Local-only signed smoke test. Opens the existing modal without any order mutation. */
public final class CameraSmoke extends Instrumentation {
    private WebView web;
    private WebView find(View view) {
        if(view instanceof WebView)return (WebView)view;
        if(view instanceof ViewGroup)for(int i=0;i<((ViewGroup)view).getChildCount();i++) {
            WebView candidate=find(((ViewGroup)view).getChildAt(i));if(candidate!=null)return candidate;
        }
        return null;
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart() {
        Bundle result=new Bundle();
        try {
            Activity activity=startActivitySync(new Intent().setClassName("asia.ygkldaq.rider","asia.ygkldaq.rider.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            AtomicBoolean ready=new AtomicBoolean();
            for(int i=0;i<30&&!ready.get();i++) {
                runOnMainSync(()->{
                    web=find(activity.getWindow().getDecorView());
                    if(web!=null)web.evaluateJavascript("Boolean(window.renderRiderNative && typeof openPhotoModal==='function')",value->ready.set("true".equals(value)));
                });
                SystemClock.sleep(1000);
            }
            if(!ready.get())throw new IllegalStateException("Rider page not ready");
            runOnMainSync(()->web.evaluateJavascript("window.submitDeliveryPhoto=function(){alert('仅验证拍照，不提交送达');};var trigger=document.createElement('button');trigger.textContent='测试送达拍照（不提交订单）';trigger.style='position:fixed;top:70px;left:12px;z-index:9999;padding:16px;background:white;color:black';trigger.onclick=function(){trigger.remove();openPhotoModal('local-camera-smoke-no-order');};document.body.appendChild(trigger)",null));
            result.putString("phase","Test trigger ready; production submission blocked");sendStatus(1,result);
            SystemClock.sleep(180000);
            runOnMainSync(()->web.evaluateJavascript("closePhotoModal()",null));
            result.putString("result","UI smoke test finished; no order submission");finish(Activity.RESULT_OK,result);
        }catch(Exception e){result.putString("error",e.getClass().getSimpleName()+": "+e.getMessage());finish(Activity.RESULT_CANCELED,result);}
    }
}
