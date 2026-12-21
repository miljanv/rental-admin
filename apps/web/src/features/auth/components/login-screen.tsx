'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff } from 'lucide-react';
import Image from 'next/image';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoginBrandPanel } from '@/features/auth/components/login-brand-panel';
import { loginFormSchema, type LoginFormValues } from '@/features/auth/schemas/login-schema';
import { getApiErrorMessage } from '@/lib/api-error';
import { clearSignOutNotice, getSignOutNotice } from '@/lib/auth-token';
import { APP_DESCRIPTION, APP_NAME } from '@/lib/env';
import { useAuth } from '@/providers/auth-provider';

export function LoginScreen() {
  const { login } = useAuth();
  const [signOutNotice, setSignOutNotice] = useState(getSignOutNotice);
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { username: '', password: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    clearSignOutNotice();
    setSignOutNotice(null);
    try {
      await login(values);
    } catch (error) {
      form.setError('root', { message: getApiErrorMessage(error) });
    }
  });

  const isSubmitting = form.formState.isSubmitting;
  const rootError = form.formState.errors.root?.message;

  return (
    <div className="bg-background grid min-h-svh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <LoginBrandPanel />

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="flex items-center gap-3 lg:hidden">
            <Image src="/logo.png" alt="" width={40} height={40} className="size-10 rounded-xl" />
            <div className="leading-tight">
              <p className="font-heading text-lg font-bold tracking-tight">{APP_NAME}</p>
              <p className="text-muted-foreground text-xs">{APP_DESCRIPTION}</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">
              Dobro došli nazad
            </h1>
            <p className="text-muted-foreground text-sm">
              Prijavite se korisničkim imenom i lozinkom koje ste dobili od administratora.
            </p>
          </div>

          <form className="space-y-4" onSubmit={onSubmit} noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="username">Korisničko ime</Label>
              <Input
                id="username"
                autoComplete="username"
                autoFocus
                disabled={isSubmitting}
                aria-invalid={Boolean(form.formState.errors.username)}
                {...form.register('username')}
              />
              {form.formState.errors.username ? (
                <p className="text-destructive text-xs">{form.formState.errors.username.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Lozinka</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  className="pr-10"
                  aria-invalid={Boolean(form.formState.errors.password)}
                  {...form.register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md outline-none focus-visible:ring-2"
                  aria-label={showPassword ? 'Sakrij lozinku' : 'Prikaži lozinku'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {form.formState.errors.password ? (
                <p className="text-destructive text-xs">{form.formState.errors.password.message}</p>
              ) : null}
            </div>

            {rootError || signOutNotice ? (
              <p className="text-destructive text-sm" role="alert">
                {rootError ?? signOutNotice}
              </p>
            ) : null}

            <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
              {isSubmitting ? 'Prijava u toku…' : 'Prijavi se'}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
