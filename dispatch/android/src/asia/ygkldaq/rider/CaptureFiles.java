package asia.ygkldaq.rider;

import java.io.File;
import java.io.IOException;
import java.util.UUID;

/** Only app-created JPEG outputs may be exposed to the delegated camera. */
final class CaptureFiles {
    private static final String NAME="capture-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.jpg";
    static File create(File directory) throws IOException {
        if(!directory.isDirectory()&&!directory.mkdirs())throw new IOException("Capture directory unavailable");
        File[] old=directory.listFiles();
        if(old!=null)for(File file:old) {
            if(file.isFile()&&file.getName().matches(NAME)&&System.currentTimeMillis()-file.lastModified()>86400000L)file.delete();
        }
        File image=new File(directory,"capture-"+UUID.randomUUID()+".jpg");
        if(!image.createNewFile())throw new IOException("Cannot create camera output");
        return image;
    }
    static File resolve(File directory,String name) throws IOException {
        if(name==null||!name.matches(NAME))throw new IOException("Invalid capture name");
        File image=new File(directory,name).getCanonicalFile();
        if(!directory.getCanonicalFile().equals(image.getParentFile())||!image.isFile())throw new IOException("Unknown capture");
        return image;
    }
}
