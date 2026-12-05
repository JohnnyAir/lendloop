import type { Metadata } from 'next';
import { SignUp } from '@clerk/nextjs';

export const metadata: Metadata = { title: 'Sign up' };

const SignUpPage = () => (
  <div className="flex flex-1 items-center justify-center px-4 py-12">
    <SignUp />
  </div>
);

export default SignUpPage;
