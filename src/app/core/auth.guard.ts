import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from './services/auth.service';

export const authGuard:CanActivateFn = (_,state) => {
  const auth=inject(AuthService); const router=inject(Router);
  return auth.load().pipe(map(user=>{
    if(!user)return router.createUrlTree(['/login'],{queryParams:{returnUrl:state.url}});
    // The API rejects everything outside /api/auth until the initial password is changed.
    return user.passwordChangeRequired && !/^\/account(?:[?#]|$)/.test(state.url) ? router.createUrlTree(['/account']) : true;
  }));
};
export const adminGuard:CanActivateFn = () => {
  const auth=inject(AuthService); const router=inject(Router);
  return auth.load().pipe(map(user=>user?.role==='ADMIN' && !user.passwordChangeRequired ? true : router.createUrlTree(['/'])));
};
export const guestGuard:CanActivateFn = () => {
  const auth=inject(AuthService); const router=inject(Router);
  return auth.load().pipe(map(user=>user ? router.createUrlTree(['/']) : true));
};
