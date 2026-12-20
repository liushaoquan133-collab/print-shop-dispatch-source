package asia.ygkldaq.rider;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/** Non-exported provider. Access requires a temporary grant for one random image URI. */
public final class CaptureProvider extends ContentProvider {
    static File directory(Context context) {return new File(context.getCacheDir(),"delivery-captures");}
    static Uri uri(Context context,File image) {return new Uri.Builder().scheme("content").authority(context.getPackageName()+".captures").appendPath(image.getName()).build();}
    @Override public boolean onCreate(){return true;}
    private File image(Uri uri) throws FileNotFoundException {
        try {
            if(!"content".equals(uri.getScheme())||!(getContext().getPackageName()+".captures").equals(uri.getAuthority())||uri.getPathSegments().size()!=1)throw new IOException("Invalid capture URI");
            return CaptureFiles.resolve(directory(getContext()),uri.getLastPathSegment());
        }catch(IOException e){throw new FileNotFoundException("Unknown camera output");}
    }
    @Override public String getType(Uri uri){return "image/jpeg";}
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order) {
        File file;try{file=image(uri);}catch(FileNotFoundException e){return null;}
        String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
        MatrixCursor cursor=new MatrixCursor(columns,1);Object[] row=new Object[columns.length];
        for(int i=0;i<columns.length;i++) {
            if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))row[i]=file.getName();
            else if(OpenableColumns.SIZE.equals(columns[i]))row[i]=file.length();
        }
        cursor.addRow(row);return cursor;
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if(!"r".equals(mode)&&!"w".equals(mode)&&!"wt".equals(mode)&&!"rw".equals(mode)&&!"rwt".equals(mode))throw new FileNotFoundException("Unsupported mode");
        return ParcelFileDescriptor.open(image(uri),ParcelFileDescriptor.parseMode(mode));
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String selection,String[] args){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String selection,String[] args){throw new UnsupportedOperationException();}
}
