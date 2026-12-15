# Changelog

## 0.1.0

- Skills view in the Activity Bar: installed skills grouped by "All projects" and "This project", with source repo, tooltips, and a mark for skills that run only when typed.
- Find Skills: live search of the skills.sh directory, with install counts and an "Installed" mark.
- Details: reviews a skill's files before install (scripts, downloads, hooks, links, whether Claude starts it on its own). The download is deleted when the panel closes; nothing in it runs.
- Install for all projects or this project, after a confirmation that shows the exact command. Progress in a notification, full log in the Skillsinator output.
- Remove, with a confirmation: through the skills CLI when it installed the skill, otherwise by moving the folder to the trash.
