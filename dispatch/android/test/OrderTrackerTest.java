package asia.ygkldaq.rider;
import java.util.*;
public class OrderTrackerTest {
    static void check(boolean value, String message) { if (!value) throw new AssertionError(message); }
    public static void main(String[] args) {
        OrderTracker tracker = new OrderTracker();
        check(tracker.update(Arrays.asList("old1", "old2")).isEmpty(), "首次打开不把历史单当新单");
        check(tracker.update(Arrays.asList("old1", "new1", "new1")).equals(Arrays.asList("new1")), "新单去重");
        OrderTracker restored = new OrderTracker(tracker.snapshot(), true);
        check(restored.update(Arrays.asList("new1", "old2")).isEmpty(), "进程重建不能重复提醒");
        check(restored.update(Arrays.asList("new2", "new3")).size() == 2, "断线后多个新单均发现");
        check(restored.update(Collections.emptyList()).isEmpty(), "空大厅不提醒");
        check(restored.update(Arrays.asList("new2")).isEmpty(), "旧单返回不重复提醒");
        System.out.println("PASS: initial baseline, duplicates, restart persistence, multiple arrivals, empty hall");
    }
}
