# syntax=docker/dockerfile:1.7
# Multi-stage build: dependencies cached separately from sources.
FROM eclipse-temurin:21-jdk-jammy AS build
WORKDIR /src
COPY pom.xml .
COPY .mvn .mvn
RUN --mount=type=cache,target=/root/.m2 ./mvnw -q -B -DskipTests dependency:go-offline || true
COPY src src
RUN --mount=type=cache,target=/root/.m2 ./mvnw -q -B -DskipTests package && \
    java -Djarmode=tools -jar target/exiwave-backend-*.jar extract --layers --destination /layers

FROM eclipse-temurin:21-jre-jammy AS runtime
RUN useradd --system --uid 10001 --home /app exiwave && mkdir -p /app && chown exiwave /app
WORKDIR /app
COPY --from=build --chown=exiwave /layers/dependencies/ ./
COPY --from=build --chown=exiwave /layers/spring-boot-loader/ ./
COPY --from=build --chown=exiwave /layers/snapshot-dependencies/ ./
COPY --from=build --chown=exiwave /layers/application/ ./
USER exiwave
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError -Djava.security.egd=file:/dev/./urandom"
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["sh", "-c", "wget -qO- http://127.0.0.1:8080/actuator/health/liveness || exit 1"]
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
