# Petites photos pour le site (boutique Saloum Automobile).
# Entrée : les petites photos 92 x 92 du logiciel (gestion/data/frey-img/<n>.jpg) et la liste des numéros utilisés par les fiches.
# Sortie : une image carrée 480 x 480, fond blanc, la pièce au milieu (pas trop agrandie pour rester nette),
#          le petit signe du coin enlevé, notre logo Saloum Automobile en bas à droite.
# Écartées : la photo où la pièce touche le coin du signe, et celles avec le sachet jaune du fournisseur.
import sys, os, json
import numpy as np
from PIL import Image, ImageFilter

SRC, LOGO, OUT, LIST = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
C, K = 480, 2.8                      # taille de l'image finale, agrandissement de la petite photo
BOX = (2, 2, 25, 20)                 # coin du signe (x0, y0, x1, y1), signe mesuré en x 8-18, y 8-14, avec une marge

# Écartées après relecture : boîtes et sachets du fournisseur, dessins de catalogue, mot du fournisseur au milieu de la photo.
EXCLUS = set([167, 758, 801, 919, 990, 2323, 2431, 2680, 3114, 3338, 3430, 3629, 3750, 3955, 4069, 4681, 4705, 4707, 4890, 5279, 5289, 5309, 5482, 5536, 5736, 6599, 7481])

logo = Image.open(LOGO).convert('RGBA')
lw = 118; lh = round(logo.height * lw / logo.width); logo = logo.resize((lw, lh), Image.LANCZOS)
ok, out_corner, out_yellow, out_hand = [], [], [], []
for n in [int(x) for x in open(LIST).read().split()]:
    if n in EXCLUS: out_hand.append(n); continue
    im = Image.open(os.path.join(SRC, '%d.jpg' % n)).convert('RGB')
    a = np.asarray(im).astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    if ((r > 190) & (g > 160) & (b < 110) & (r - b > 90)).mean() > 0.025: out_yellow.append(n); continue
    x0, y0, x1, y1 = BOX
    ring = np.ones((92, 92), bool); ring[:] = False
    ring[max(0, y0 - 3):y1 + 4, max(0, x0 - 3):x1 + 4] = True; ring[y0:y1 + 1, x0:x1 + 1] = False
    if (a.min(axis=2)[ring] < 228).mean() > 0.02: out_corner.append(n); continue
    a2 = np.asarray(im).copy(); a2[y0:y1 + 1, x0:x1 + 1] = 255
    im = Image.fromarray(a2)
    s = round(92 * K)
    big = im.resize((s, s), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))
    cv = Image.new('RGB', (C, C), (255, 255, 255))
    cv.paste(big, ((C - s) // 2, (C - s) // 2 - 14))
    cv.paste(logo, (C - lw - 16, C - lh - 16), logo)
    cv.save(os.path.join(OUT, '%d.jpg' % n), quality=84, optimize=False, progressive=True)
    ok.append(n)
json.dump({'ok': ok, 'coin': out_corner, 'jaune': out_yellow, 'relues': out_hand}, open(os.path.join(OUT, '_liste.json'), 'w'))
print(len(ok), 'faites ;', len(out_corner), 'écartées (coin) ;', len(out_yellow), 'écartées (sachet jaune) ;', len(out_hand), 'écartées (relecture)')
