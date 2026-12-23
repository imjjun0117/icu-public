FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY . .
RUN mvn -B -pl collector,agent -am -DskipTests package

FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
COPY --from=build /workspace/agent/target/agent-0.1.0-SNAPSHOT.jar /app/agent.jar
COPY --from=build /workspace/collector/target/collector-*-1.0.1.jar /app/collectors/
ENV ICU_COLLECTORS=/app/collectors
USER 10001:10001
ENTRYPOINT ["java", "-jar", "/app/agent.jar"]
