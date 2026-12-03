# Privacidad y telemetría de adopción — SICOVEN

Este software incorpora telemetría técnica de adopción activada automáticamente. No muestra un diálogo de consentimiento ni requiere que el usuario habilite una opción.

## Eventos y datos técnicos
- Instalación y primera apertura, con fecha/hora de recepción en el servidor.
- Identificador aleatorio persistente de instalación, transformado en hash en el servidor para deduplicar y contar instalaciones sin conservar el identificador original en el registro analítico.
- Producto, versión y plataforma/sistema operativo.
- Ubicación geográfica aproximada (país, región o ciudad), cuando la infraestructura la proporciona a partir de la IP.

## Límites
- No utiliza GPS ni sensores de ubicación.
- No recopila ubicación precisa.
- No registra nombres, correos, teléfonos, documentos, archivos ni contenido u operaciones del usuario dentro del programa.
- La telemetría se envía en segundo plano y no debe bloquear el funcionamiento si no hay conexión o el servicio no está disponible.

## Finalidad
Medir la distribución y adopción del producto, distinguir versiones/plataformas y conocer su alcance geográfico aproximado mediante estadísticas técnicas en CRM-SICOVEN.

La descarga se mide desde el sitio de distribución cuando dicho sitio instrumenta sus enlaces de descarga; el software instalado no puede determinar por sí solo si el usuario descargó el paquete desde una página web, un espejo o una copia compartida.

Para consultas de privacidad, contactar al desarrollador por el canal oficial de soporte o repositorio del producto.
