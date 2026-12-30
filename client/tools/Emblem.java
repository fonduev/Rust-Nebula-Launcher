import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.File;

// Generate the native, tintable texture from the issuer's original artwork.
// Run from client/ with java tools/Emblem.java <launcher icon master>.
class Emblem {
    public static void main(String[] args) throws Exception {
        var input = ImageIO.read(new File(args[0]));
        int width = input.getWidth(), height = input.getHeight();
        int left = width, top = height, right = 0, bottom = 0;
        int[] coverage = new int[width * height];
        for (int y = 0; y < height; y++) for (int x = 0; x < width; x++) {
            int pixel = input.getRGB(x, y);
            int ink = (pixel >>> 8) & 255;
            int alpha = Math.clamp((ink - 34) * 255 / 198, 0, 255) * (pixel >>> 24) / 255;
            coverage[y * width + x] = alpha;
            if (alpha >= 128) {
                left = Math.min(left, x); right = Math.max(right, x);
                top = Math.min(top, y); bottom = Math.max(bottom, y);
            }
        }
        int edge = Math.max(right-left, bottom-top) + 5;
        if (edge < 16) throw new IllegalArgumentException("No white mark found");
        File out = new File("src/main/resources/assets/nebula_client/textures/gui");
        out.mkdirs();
        for (int size : new int[] {512, 64}) {
            var result = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
            for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
                int sum = 0;
                int n = Math.max(4, edge / size);
                for(int j = 0; j < n; j++) for (int i = 0; i < n; i++) {
                    int px = (left + right - edge) / 2 + (int)((x + (i+.5)/n)*edge/size);
                    int py = (top + bottom - edge) / 2 + (int)((y + (j+.5)/n)*edge/size);
                    if(px>=0 && py>=0 && px<width && py<height) sum += coverage[py*width + px];
                }
                result.setRGB(x, y, ((sum/(n*n)) << 24) | 0xffffff);
            }
            ImageIO.write(result,"png",new File(out, size == 512 ? "emblem.png" : "mark.png"));
        }
    }
}
