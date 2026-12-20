package asia.ygkldaq.rider;
import java.util.*;

/** Only committed successful hall snapshots are passed here. */
public final class OrderTracker {
    private final LinkedHashSet<String> seen = new LinkedHashSet<>();
    private boolean initialized;
    public OrderTracker() {}
    public OrderTracker(Collection<String> ids, boolean initialized) { seen.addAll(ids);this.initialized=initialized; }
    public List<String> update(Collection<String> ids) {
        List<String> fresh = new ArrayList<>();
        for (String id : ids) {
            if (id == null || id.isEmpty()) continue;
            if (seen.add(id) && initialized) fresh.add(id);
        }
        initialized = true;
        while (seen.size()>4096) seen.remove(seen.iterator().next());
        return fresh;
    }
    public List<String> snapshot() { return new ArrayList<>(seen); }
}
