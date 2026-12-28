# Habits

A small personal habit tracker: water, workouts, mood and cycle. It runs as a web page that you add to your iPhone's Home Screen.

Your entries are **not** in this repository. They are stored in your own Supabase database, behind your login.

## Setup

### 1. Supabase project
1. Create a free account at supabase.com and make a new project.
2. For the region, choose the specific region **Central EU (Frankfurt)**. It can't be changed later.
3. Let it make a strong database password, and save it in your password manager.

### 2. Database
Open **SQL Editor**, paste everything from `supabase/setup.sql` and press **Run**. It should say it succeeded.

### 3. Your login
1. Under **Authentication > Users**, choose **Add user > Create new user**. Enter your email and a long password, and tick **Auto confirm user**.
2. In the sign-in settings under **Authentication**, turn off **Allow new users to sign up**.

### 4. Reminders
1. Under **Edge Functions**, create a new function in the browser editor. Name it exactly `reminders`.
2. Replace the example code with everything from `supabase/reminders.ts` and deploy.
3. In the function's settings, turn off **Verify JWT**. The function does its own checks.

### 5. Connect the app
Open `config.js` in a text editor and fill in:
- `url`: the project URL, like `https://abcdefgh.supabase.co`
- `key`: the **publishable** key, which starts with `sb_publishable_`

Never put a key that starts with `sb_secret_` in this file.

### 6. GitHub
1. Create a new **public** repository, for example `habits`.
2. Choose **uploading an existing file** and drag in everything inside this folder, including the subfolders. Commit.
3. Under **Settings > Pages**, choose **Deploy from a branch**, then **main** and **/ (root)**, and save.
4. After a minute or two the app is at `https://YOUR-NAME.github.io/habits/`.

### 7. iPhone
1. Open the address in Safari, tap **Share > Add to Home Screen**.
2. Open the app from the Home Screen icon and log in.
3. Go to **Settings > Turn on notifications**, say yes, and send a test.

## Good to know
- To see the app without an account, add `?demo` to the address. Nothing is saved there.
- Free Supabase projects have no backups, so export a CSV now and then.
- A free project can be paused after a week with very little use. Your data stays, and you can restore the project from the Supabase dashboard.

Fonts: Manrope and Unbounded, under the SIL Open Font License (see `fonts/`). Login and database library: supabase-js (MIT).
