# syntax=docker/dockerfile:1.7
# Build the Spring Boot fat jar, then run it directly. (Layered extraction was removed: it produced
# a classpath the JarLauncher couldn't resolve at runtime.)
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
COPY src src
RUN --mount=type=cache,target=/root/.m2 mvn -B -Dmaven.test.skip=true package

FROM eclipse-temurin:21-jre-jammy AS runtime
RUN useradd --system --uid 10001 --home /app exiwave && mkdir -p /app && chown exiwave /app
WORKDIR /app
COPY --from=build --chown=exiwave /src/target/exiwave-backend-*.jar /app/app.jar
USER exiwave
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError -Djava.security.egd=file:/dev/./urandom"
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["sh", "-c", "wget -qO- http://127.0.0.1:8080/actuator/health/liveness || exit 1"]
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
