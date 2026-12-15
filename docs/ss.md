# `.ss` - sticker animado con sonido

Genera un sticker animado con sonido a partir de un video adjunto o citado, o de un enlace de YouTube/TikTok. También combina foto + audio o audio + foto.

## Uso

```
.ss [-c] [inicio [fin]] [nombre]
```

- `-c`, `completo` o `entero` priorizan conservar la duración completa del video.
- `inicio` y `fin` se escriben en segundos o en formato reloj (`1:59` = 119 s) y recortan ese tramo:
  - `.ss 10` = del segundo 10 al final.
  - `.ss 10 20` o `.ss 10-20` = del segundo 10 al 20.
- `nombre` es el nombre con el que se guarda el sticker.

## Qué hace con videos en bucle

- Si el video repite el mismo tramo en bucle, codifica solo la intro más un ciclo (WhatsApp repite el sticker) y conserva el audio completo.
- Si el bucle global no aparece pero el cuerpo del personaje repite su ciclo (aunque cambien la boca, el lip-sync o el texto), codifica solo ese sub-ciclo y mantiene el audio completo.
- El peso se mantiene bajo el límite de ~950 KB que reproduce WhatsApp.
- Si no cabe entero con buena calidad, conserva el mayor tramo posible a calidad normal.
