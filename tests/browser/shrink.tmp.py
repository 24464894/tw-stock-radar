import glob
from PIL import Image
for f in glob.glob('samples/*.png'): Image.open(f).convert('RGB').save(f[:-3] + 'webp', quality=90)
