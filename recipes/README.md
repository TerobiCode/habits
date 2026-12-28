# Recipes

Picks something to eat from your own favourites. It shares the database, login and web address with Habits, so this folder must sit inside the Habits repository.

1. **Database:** in Supabase, open your Habits project and then **SQL Editor**. Paste everything from `recipes.sql` and press **Run**. If it warns about destructive operations, that is only the line that replaces the app's own access rule. It should say "Success. No rows returned".
2. **GitHub:** open your Habits repository, choose **Add file > Upload files**, drag in the whole `recipes` folder and commit.
3. **iPhone:** after a minute or two, open your Habits address in Safari with `recipes/` added at the end. Tap **Share > Add to Home Screen**.
4. **Log in** from the new icon, with the same email and password as in Habits.

To see the app without logging in, add `?demo` to the address. Nothing is saved there.
