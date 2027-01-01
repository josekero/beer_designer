package com.beerdesigner.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.beerdesigner.config.ApiExceptionHandler;
import java.time.Clock;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.web.server.ResponseStatusException;

class LoginAttemptLimiterTest {
  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private final Clock clock = mock(Clock.class);
  private final LoginAttemptLimiter limiter = new LoginAttemptLimiter(clock);

  @BeforeEach void start() { when(clock.instant()).thenReturn(START); }

  @Test
  void blocksTheAccountForThatClientUntilTheWindowEnds() {
    fail(LoginAttemptLimiter.MAX_PER_ACCOUNT, "10.0.0.1", "Brewer@Example.com");
    assertBlocked("10.0.0.1", " brewer@example.com ");
    assertThatCode(() -> limiter.acquire("10.0.0.2", "brewer@example.com")).doesNotThrowAnyException();
    assertThatCode(() -> limiter.acquire("10.0.0.1", "other@example.com")).doesNotThrowAnyException();

    when(clock.instant()).thenReturn(START.plus(LoginAttemptLimiter.WINDOW));
    assertThatCode(() -> limiter.acquire("10.0.0.1", "brewer@example.com")).doesNotThrowAnyException();
  }

  @Test
  void aSuccessfulLoginClearsPreviousFailures() {
    fail(LoginAttemptLimiter.MAX_PER_ACCOUNT, "10.0.0.1", "brewer@example.com");
    limiter.succeeded("10.0.0.1", "brewer@example.com");
    assertThatCode(() -> limiter.acquire("10.0.0.1", "brewer@example.com")).doesNotThrowAnyException();
  }

  @Test
  void blocksAClientThatTriesManyAccounts() {
    for (int index = 0; index < LoginAttemptLimiter.MAX_PER_CLIENT; index++)
      limiter.acquire("10.0.0.1", "user" + index + "@example.com");
    assertBlocked("10.0.0.1", "another@example.com");
  }

  @Test
  void tellsTheClientWhenToRetry() {
    fail(LoginAttemptLimiter.MAX_PER_ACCOUNT, "10.0.0.1", null);
    when(clock.instant()).thenReturn(START.plusSeconds(60));
    assertThatThrownBy(() -> limiter.acquire("10.0.0.1", null))
        .isInstanceOfSatisfying(ResponseStatusException.class, error -> {
          var response = new ApiExceptionHandler().responseStatus(error);
          assertThat(response.getStatusCode().value()).isEqualTo(429);
          assertThat(response.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("840");
          assertThat(response.getBody()).containsEntry("message",
              "Demasiados intentos de acceso. Vuelve a intentarlo en 14 min.");
        });
  }

  private void fail(int times, String client, String email) {
    for (int attempt = 0; attempt < times; attempt++) limiter.acquire(client, email);
  }

  private void assertBlocked(String client, String email) {
    assertThatThrownBy(() -> limiter.acquire(client, email)).isInstanceOfSatisfying(ResponseStatusException.class,
        error -> assertThat(error.getStatusCode().value()).isEqualTo(429));
  }
}
