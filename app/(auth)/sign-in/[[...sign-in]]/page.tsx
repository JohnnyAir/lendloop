import type { Metadata } from 'next';
import { SignIn } from '@clerk/nextjs';

export const metadata: Metadata = { title: 'Sign in' };

const SignInPage = () => (
  <div className="flex flex-1 items-center justify-center px-4 py-12">
    <SignIn />
  </div>
);

export default SignInPage;
