package asia.ygkldaq.rider;

import java.io.File;
import java.nio.file.Files;

public final class CaptureFilesTest {
    public static void main(String[] args) throws Exception {
        File root=Files.createTempDirectory("rider-photo-test-").toFile();
        File image=null;
        try {
            image=CaptureFiles.create(root);
            if(!image.isFile()||image.length()!=0)throw new AssertionError("Camera needs an empty output file");
            if(!CaptureFiles.resolve(root,image.getName()).equals(image))throw new AssertionError("Expected own output");
            String[] denied={"../token","/etc/passwd","capture.jpg","..",image.getName()+"/../token",null};
            for(String name:denied) {
                try {CaptureFiles.resolve(root,name);throw new AssertionError("Accepted unsafe path: "+name);}
                catch(java.io.IOException expected){}
            }
            try {CaptureFiles.resolve(root,"capture-00000000-0000-0000-0000-000000000000.jpg");throw new AssertionError("Accepted nonexistent image");}
            catch(java.io.IOException expected){}
            System.out.println("PASS: camera output exists, restricted image names, traversal and nonexistent files rejected");
        } finally {if(image!=null)image.delete();root.delete();}
    }
}
