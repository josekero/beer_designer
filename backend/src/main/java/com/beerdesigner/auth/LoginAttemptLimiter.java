package com.beerdesigner.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Limits failed logins per client and account, with a wider limit per client against password spraying.
 *
 * <p>Attempts are counted before the password is checked, so parallel requests cannot exceed the limit.
 * The account limit includes the client address: a third party cannot lock somebody else's account from
 * another address. State is kept in memory because the application runs as a single instance.</p>
 */
@Component
public class LoginAttemptLimiter {
  static final int MAX_PER_ACCOUNT = 5;
  static final int MAX_PER_CLIENT = 50;
  static final Duration WINDOW = Duration.ofMinutes(15);
  private static final int PURGE_THRESHOLD = 10_000;

  private final ConcurrentHashMap<String, Attempts> attempts = new ConcurrentHashMap<>();
  private final Clock clock;

  @Autowired
  public LoginAttemptLimiter() { this(Clock.systemUTC()); }
  LoginAttemptLimiter(Clock clock) { this.clock = clock; }

  /** Counts an attempt, or rejects it with 429 when the client or the account is over its limit. */
  public void acquire(String client, String email) {
    if (attempts.size() > PURGE_THRESHOLD) purgeExpired();
    count(clientKey(client), MAX_PER_CLIENT);
    count(accountKey(client, email), MAX_PER_ACCOUNT);
  }

  /** Forgets the account's failures and gives the client back the attempt that succeeded. */
  public void succeeded(String client, String email) {
    attempts.remove(accountKey(client, email));
    attempts.computeIfPresent(clientKey(client),
        (key, value) -> value.count() <= 1 ? null : new Attempts(value.count() - 1, value.expiresAt()));
  }

  private void count(String key, int limit) {
    Instant now = clock.instant();
    var blockedUntil = new AtomicReference<Instant>();
    attempts.compute(key, (ignored, value) -> {
      if (value == null || !value.expiresAt().isAfter(now)) return new Attempts(1, now.plus(WINDOW));
      if (value.count() >= limit) {
        blockedUntil.set(value.expiresAt());
        return value;
      }
      return new Attempts(value.count() + 1, value.expiresAt());
    });
    if (blockedUntil.get() != null) throw new TooManyAttemptsException(Duration.between(now, blockedUntil.get()));
  }

  private void purgeExpired() {
    Instant now = clock.instant();
    attempts.values().removeIf(value -> !value.expiresAt().isAfter(now));
  }

  private static String clientKey(String client) { return "client:" + client; }
  private static String accountKey(String client, String email) {
    // Hashed so that an oversized email cannot be used to fill the memory.
    return "account:" + AuthService.hash(client + "|" + (email == null ? "" : email.trim().toLowerCase(Locale.ROOT)));
  }

  private record Attempts(int count, Instant expiresAt) {}

  static final class TooManyAttemptsException extends ResponseStatusException {
    private final long retryAfterSeconds;
    TooManyAttemptsException(Duration wait) {
      super(HttpStatus.TOO_MANY_REQUESTS, "Demasiados intentos de acceso. Vuelve a intentarlo en "
          + Math.max(1, Math.ceilDiv(wait.toSeconds(), 60)) + " min.");
      this.retryAfterSeconds = Math.max(1, wait.toSeconds());
    }
    @Override public HttpHeaders getHeaders() {
      HttpHeaders headers = new HttpHeaders();
      headers.set(HttpHeaders.RETRY_AFTER, Long.toString(retryAfterSeconds));
      return headers;
    }
  }
}
