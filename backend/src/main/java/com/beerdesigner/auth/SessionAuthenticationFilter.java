package com.beerdesigner.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class SessionAuthenticationFilter extends OncePerRequestFilter {
  public static final String SESSION_COOKIE = "BEER_SESSION";
  public static final String CSRF_COOKIE = "XSRF-TOKEN";
  /** Only authority of an account that still has its initial password: it opens nothing but /api/auth. */
  public static final String PASSWORD_CHANGE_REQUIRED = "PASSWORD_CHANGE_REQUIRED";
  private final AuthService auth;

  public SessionAuthenticationFilter(AuthService auth) { this.auth = auth; }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    String token = cookie(request, SESSION_COOKIE);
    var authenticated = auth.authenticate(token);
    if (authenticated != null) {
      var user = authenticated.user();
      var authorities = List.of(new SimpleGrantedAuthority(
          user.passwordChangeRequired() ? PASSWORD_CHANGE_REQUIRED : "ROLE_" + user.role()));
      SecurityContextHolder.getContext().setAuthentication(
          new UsernamePasswordAuthenticationToken(user, token, authorities));
    }
    chain.doFilter(request, response);
  }

  public static String cookie(HttpServletRequest request, String name) {
    if (request.getCookies() == null) return null;
    for (Cookie cookie : request.getCookies()) if (name.equals(cookie.getName())) return cookie.getValue();
    return null;
  }
}
