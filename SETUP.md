# Set up sign-in
1. Create a project at supabase.com. In **SQL Editor**, run `supabase/schema.sql` once.
2. **Authentication > URL Configuration**: set Site URL to your GitHub Pages address.
3. Put the Project URL and publishable (anon) key in `js/auth/config.js`. Never use the secret key.
4. Push to GitHub, open the site, create your account, then run in SQL Editor:
   `update public.profiles set role='admin', status='active' where email='you@example.com';`
5. New users stay pending until you approve them in the **Admin** tab.

## Offline and security limits
* Offline sign-in works for 7 days after the last online sign-in on that device. A user disabled meanwhile is only blocked once that device signs in online or the 7 days end.
* RLS protects the data in Supabase. The login screen cannot protect files hosted on GitHub Pages: anyone can download the app code.
* After changing files, bump `V` in `sw.js`.
