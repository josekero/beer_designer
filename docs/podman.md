# Despliegue local con Podman

Esta versión empaqueta el frontend Angular, una base de datos PostgreSQL local, un backend Spring Boot 4.1 sobre Java 25 LTS y una capa de observabilidad con Prometheus y Grafana. El frontend se sirve con Nginx como SPA, mientras que el backend expone una API REST sobre PostgreSQL.

## Requisitos

- Podman instalado en `/Users/jaquero/Documents/Applications/homebrew/bin/podman`
- Podman machine arrancada en macOS
- Java 25 para compilar o ejecutar el backend fuera de contenedores

Comprueba Podman:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman --version
```

Si la máquina no está arrancada:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine start
```

## Construir la imagen

Desde la raíz del proyecto:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman build -t beer-designer-frontend:local .
```

La primera vez descargará las imágenes base `node:24.13.1-alpine` y `nginx:1.30.3-alpine3.23`.

## Levantar la aplicación

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman run --rm \
  --name beer-designer-frontend \
  -p 8080:80 \
  beer-designer-frontend:local
```

Abre:

```txt
http://localhost:8080
```

Si el puerto `8080` está ocupado, usa otro puerto local. Por ejemplo:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman run -d --replace \
  --name beer-designer-frontend \
  -p 8081:80 \
  beer-designer-frontend:local
```

Abre:

```txt
http://localhost:8081
```

## PostgreSQL local

El proyecto incluye un servicio `postgres` en `compose.yaml`. El esquema y los datos iniciales los crea el backend al
arrancar con sus migraciones Flyway. No montes `db/init` en el contenedor: crea las mismas tablas y las migraciones
fallan en una base de datos nueva.

Credenciales locales:

```txt
DB: beerdb
USER: beeruser
PASSWORD: beerpass
HOST: localhost
PORT: 5432
```

Puedes cambiar la contraseña con `POSTGRES_PASSWORD` antes del primer arranque. En un volumen ya creado hay que
cambiarla también dentro de PostgreSQL con `ALTER USER`.

Scripts SQL de referencia, que no se usan en el despliegue:

```txt
db/init/01_schema.sql
db/init/02_seed_catalog.sql
```

El seed se genera desde los XML actuales:

```bash
node scripts/generate-postgres-seed.mjs
```

### Levantar PostgreSQL con Podman directo

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman volume create beer_postgres_data

/Users/jaquero/Documents/Applications/homebrew/bin/podman run -d --replace \
  --name beer-designer-postgres \
  -e POSTGRES_DB=beerdb \
  -e POSTGRES_USER=beeruser \
  -e POSTGRES_PASSWORD=beerpass \
  -p 127.0.0.1:5432:5432 \
  -v beer_postgres_data:/var/lib/postgresql/data \
  docker.io/library/postgres:16-alpine
```

Verifica que acepta conexiones:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman exec beer-designer-postgres pg_isready -U beeruser -d beerdb
```

Consulta conteos básicos:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman exec beer-designer-postgres \
  psql -U beeruser -d beerdb \
  -c "SELECT 'bjcp_styles' AS table_name, count(*) FROM bjcp_styles UNION ALL SELECT 'recipes', count(*) FROM recipes;"
```

Parar PostgreSQL:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman stop beer-designer-postgres
```

Eliminar los datos persistidos (borra recetas y usuarios) para que Flyway recree la base desde cero:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman stop beer-designer-postgres
/Users/jaquero/Documents/Applications/homebrew/bin/podman volume rm beer_postgres_data
```

## Alternativa con compose

Este repositorio incluye `compose.yaml` con `frontend`, `postgres`, `backend`, `backup`, `prometheus` y `grafana`. Las copias de seguridad se explican en el `README.md`. Cuando Podman tenga un proveedor de compose disponible, puedes levantar todo así:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman compose up --build
```

Y pararlo con:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman compose down
```

`podman compose` necesita un proveedor externo como `podman-compose` o `docker-compose`. En este equipo está instalado `podman-compose 1.6.0` dentro de un entorno virtual aislado:

```txt
~/.local/share/podman-compose-venv
```

El ejecutable está enlazado en el directorio Homebrew incluido en `PATH`:

```txt
/Users/jaquero/Documents/Applications/homebrew/bin/podman-compose
```

Comprueba que Podman encuentra el proveedor y que la configuración es válida:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman compose version
/Users/jaquero/Documents/Applications/homebrew/bin/podman compose -f compose.yaml config --services
```

La instalación directa con `brew install podman-compose` puede intentar recompilar OpenSSL y Python debido al prefijo Homebrew personalizado. Si fuera necesario reinstalarlo, utiliza un entorno virtual para evitar modificar el Python administrado por Homebrew.

## Observabilidad con Prometheus y Grafana

Al levantar `compose.yaml`, Spring Boot publica métricas Micrometer en:

```txt
http://localhost:8082/actuator/prometheus
```

Prometheus las consulta cada 15 segundos y conserva 30 días de series temporales en el volumen `beer_prometheus_data`. Grafana se provisiona automáticamente con el datasource y el dashboard `Beer Designer · Runtime`.

La aplicación muestra el acceso `Analítica` únicamente a administradores. También puede abrirse directamente mediante:

```txt
http://localhost:8081/grafana/d/beer-designer-runtime/beer-designer-runtime?orgId=1&refresh=10s
```

Nginx valida la cookie de sesión contra `/api/admin/authorize` antes de servir cualquier ruta de Grafana; una
cuenta normal o una petición anónima recibe `401/403`. La cuenta interna de Grafana sigue configurándose con
estas variables, que deben cambiarse fuera del entorno local:

```txt
GRAFANA_ADMIN_USER=admin
GRAFANA_ADMIN_PASSWORD=beer-grafana-admin
GRAFANA_ROOT_URL=http://localhost:8081/grafana/
```

En un QNAP o servidor remoto, configura `GRAFANA_ROOT_URL` con la URL pública real. Los archivos versionados se encuentran en:

```txt
observability/prometheus/prometheus.yml
observability/grafana/provisioning
observability/grafana/dashboards
```

Comprobar que Prometheus ve el backend:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman exec beer-designer-prometheus \
  wget -qO- 'http://localhost:9090/api/v1/query?query=up%7Bjob%3D%22beer-designer-backend%22%7D'
```

## Backend Spring Boot

### Primer acceso y variables de autenticación

La migración multiusuario conserva las recetas, elaboraciones y breweries existentes y las asigna a la cuenta
administradora local:

```txt
Email: admin@beerdesigner.local
Contraseña inicial: BeerDesigner-Admin-2026!
```

Cámbiala en el primer acceso. Para otro entorno configura antes del primer arranque:

```bash
export ADMIN_EMAIL='admin@tu-dominio.example'
export ADMIN_PASSWORD='una-clave-larga-y-unica'
export ADMIN_NAME='Administrador'
export AUTH_SECURE_COOKIE=true
```

`AUTH_SECURE_COOKIE=true` requiere HTTPS. PostgreSQL y el volumen de imágenes conservan cuentas, sesiones,
avatares y logos al reconstruir los contenedores.

El backend vive en `backend/`, utiliza Java 25 LTS con Spring Boot 4.1 y expone una API REST sobre PostgreSQL. La imagen se construye con `maven:3.9.16-eclipse-temurin-25-alpine` y se ejecuta sobre `eclipse-temurin:25.0.3_9-jre-alpine-3.23`.

Comprueba la versión local antes de compilar fuera de Podman:

```bash
java -version
mvn -version
```

Compilar localmente:

```bash
cd /Users/jaquero/Documents/angular_ws/beerProject/backend
mvn -B package -DskipTests
```

Arrancar localmente contra el Postgres publicado en `localhost:5432`:

```bash
cd /Users/jaquero/Documents/angular_ws/beerProject/backend
SERVER_PORT=8082 java -jar target/beer-designer-backend-0.1.0-SNAPSHOT.jar --debug=false
```

Endpoints principales:

```txt
http://localhost:8082/api/health
http://localhost:8082/actuator/health
http://localhost:8082/actuator/prometheus
http://localhost:8082/api/catalog/bjcp-styles
http://localhost:8082/api/catalog/hops
http://localhost:8082/api/catalog/malts
http://localhost:8082/api/catalog/yeasts
http://localhost:8082/api/catalog/water-profiles
http://localhost:8082/api/recipes
http://localhost:8082/api/recipes/sample-american-ipa
```

Construir imagen del backend:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman build -t beer-designer-backend:local ./backend
```

Arrancar backend en contenedor contra el Postgres ya publicado en el host:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman run -d --replace \
  --name beer-designer-backend \
  -e SPRING_DATASOURCE_URL=jdbc:postgresql://host.containers.internal:5432/beerdb \
  -e SPRING_DATASOURCE_USERNAME=beeruser \
  -e SPRING_DATASOURCE_PASSWORD=beerpass \
  -p 127.0.0.1:8082:8080 \
  beer-designer-backend:local
```

Verificar:

```bash
curl -s http://localhost:8082/api/health
curl -s http://localhost:8082/api/recipes
```

## Parar el contenedor

En otra terminal:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman stop beer-designer-frontend
```

## Verificar que responde

```bash
curl -I http://localhost:8081/
```

Respuesta esperada:

```txt
HTTP/1.1 200 OK
Server: nginx
```

## Ver contenedores e imágenes

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman ps
/Users/jaquero/Documents/Applications/homebrew/bin/podman images
```

## Reconstruir después de cambios

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman build -t beer-designer-frontend:local .
/Users/jaquero/Documents/Applications/homebrew/bin/podman run --rm --name beer-designer-frontend -p 8080:80 beer-designer-frontend:local
```

Si el contenedor anterior sigue activo:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman stop beer-designer-frontend
```

## Troubleshooting de la VM de Podman

En macOS, Podman usa una VM Linux. Si ves algo como:

```txt
Cannot connect to Podman socket
vfkit exited unexpectedly
Currently starting
ssh: handshake failed
```

comprueba el estado:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine list
/Users/jaquero/Documents/Applications/homebrew/bin/podman system connection list
```

### Podman 6, libkrun y `krunkit`

Con Podman 6 puede aparecer este error al arrancar la machine:

```txt
Error: exec: "krunkit": executable file not found in $PATH
```

Eso significa que la VM se creó con provider `libkrun`, pero falta el binario `krunkit`. En este entorno Homebrew lo muestra como:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/brew search krun
```

Solución:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/brew install slp/krunkit/krunkit
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine start podman-machine-default
```

Alternativa, si prefieres no instalar `krunkit`, es crear una machine con provider `applehv`:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine init --provider applehv --cpus 4 --memory 4096 --disk-size 40 beer-applehv
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine start beer-applehv
```

Intenta arrancarla:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine start podman-machine-default
```

Si queda bloqueada en `Currently starting`, prueba un reinicio de la VM:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine stop podman-machine-default
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine start podman-machine-default
```

Si aun así falla, la opción limpia es recrear la machine, pero eso puede borrar imágenes y contenedores de esa VM:

```bash
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine rm podman-machine-default
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine init
/Users/jaquero/Documents/Applications/homebrew/bin/podman machine start
```

Haz esto último solo si no tienes nada importante dentro de esa machine.
