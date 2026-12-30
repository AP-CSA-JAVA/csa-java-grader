# CSA Java Grader

Grades AP CSA Java submissions straight from a Canvas **Download Submissions** zip. Everything runs in the browser tab: student code is never uploaded anywhere. The one exception is **Email students**, which sends only the emails you choose, through your own Google account.

For each student it shows the rubric columns separately:

| Column | How it's scored |
|---|---|
| **Compilation & Output** | Compiled as Java 8, the course version. A program that only compiles as Java 17 (it used `var`, records, switch arrows…) is graded as Java 17 with no penalty and flagged **JAVA 17**; see *Newer Java* below. The assignment's checks run against the code and against scripted runs where the grader types the answers. The same problem repeating across runs counts once. 0 failed → 5, 1 → 4, up to half → 3, more → 2. Doesn't compile → 2 (≤ 2 errors) or 1. |
| **Documentation & Style** | Oracle code conventions. Each *type* of mistake counts once; students see every line. 0 types → 5, 1 → 4, 2–3 → 3, 4–5 → 2, 6+ → 1. The header is skipped. In a `switch`, `case` labels may line up with `switch` (Oracle's convention) or be indented one level (what most editors do). |
| **Submission** | A `.java` file plus test cases: a document or screenshot (png, jpg, pdf, docx, txt…), or a comment in the code labeled `TEST CASE 1:`, `TEST CASE 2:`… (any capitalization, any comment style). Missing test cases → 4. |
| **Header** | −1 if missing, or if any field is blank or still a placeholder like `[Your Full Name]`. Partner is optional: None, N/A, blank or a missing Partner line never costs the point. Accepts any comment style (`//`, `/* */`, `/** */`, the bordered `/*=====` header), a header placed below the imports (the student is told to move it up), several fields on one line, `Label - value` lines, and Javadoc `@author`. |
| **Suggested** | Average of the three columns, never higher than Compilation & Output; then the grading-note caps (no compile ≤ 2, no test cases ≤ 4) and the header deduction. Type in **Final** to override. |

Every number above lives in `js/config.js`.

## Put it on GitHub Pages (web editor only)

1. On GitHub, create a new **public** repository, e.g. `csa-java-grader`.
2. **Add file → Upload files**, then drag in everything from this folder (keep the folders). The biggest file, `lib/ecj-3.36.0.jar`, is about 3 MB. Make sure the hidden `.nojekyll` file comes along; if your computer hides it, create an empty file named `.nojekyll` with **Add file → Create new file**.
3. **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, Branch `main`, folder `/ (root)`. Save.
4. After a minute the site is at `https://<your-account>.github.io/csa-java-grader/`.

## Using it

1. In Canvas: Assignment → **Download Submissions**.
2. Open the grader. The first time on a computer, click **Load assignments** and choose your private assignments zip (see below). Pick the assignment and drop the Canvas zip.
3. Wait for **Java ready** (the first load downloads the Java runtime, then the browser caches it), then **Grade all**.
4. Open a row for the details and the student feedback. **Copy for Canvas** copies the feedback for a SpeedGrader comment. **Export CSV** saves every score and comment.
5. **Print correction sheets** makes one PDF for the class: at most two pages per student (suggested score, a numbered fix list with checkboxes, style notes), padded so a double-sided print is one sheet of paper each. Each row also has its own **Correction sheet (PDF)** button for reprints.
6. **Class summary (PDF)** makes one landscape PDF for you, not the students: the class average and score spread, a table of every student's Compilation & Output, Documentation & Style and Submission scores with the header deduction, suggested and final score, and the most common program and style mistakes across the class with who made them. Save one after each grading run as a record.

7. **Email students** sends each student their feedback and correction sheet from your school Google account. It needs a one-time setup (a small Google Apps Script mailer and a Canvas gradebook export as the roster): see [EMAIL-SETUP.md](EMAIL-SETUP.md). A test run sends to you first, and nobody gets the same assignment twice.

Results are saved in your browser. If a reload is needed, drop the same zip again and it continues where it left off. **Clear saved** starts over.

## Your assignments (kept private)

Only **Any assignment (compile, style, header only)** is built into this site. The files that test each assignment (its typed inputs, expected output and required methods) live in a **private** repository, so students who find this site can't see what is checked.

To grade with them:

1. On GitHub, open the private repository → **Code → Download ZIP**.
2. In the grader, click **Load assignments** and choose that zip. The grader finds the `specs` folder inside it.
3. Pick the assignment from the dropdown as usual.

The assignments are kept in this browser only (nothing is uploaded). Load the zip again after you edit an assignment, or when you grade on another computer. **Remove** clears them from the browser, which is worth doing on a shared computer.

Adding an assignment and testing changes are explained in the private repository's README.

## FRQs

FRQs are graded **one rubric point at a time**, like an AP reader would (same scores as the desktop FRQ grader, except that small slips are auto-fixed; see below):

1. On GitHub, open the private **frq-grader** repository → **Code → Download ZIP**.
2. Click **Load assignments** and choose that zip. Your FRQs appear in their own **FRQ** list under the Assignment list, grouped by set (Unit 2 … Unit 5, AP Set 1 …), for example *FRQ 5.D: CultureSample … assessed*. Picking an FRQ clears the Assignment list and the other way round.
   They're added next to the assignments you already loaded, not instead of them. Only each FRQ's config, grader and support classes are kept,
   never the answer keys.
3. Pick the FRQ, drop the Canvas zip, **Grade all**.

Each student gets a score out of the FRQ's points. Open a row to see every rubric point (✓ / ✗) with the reason a point was lost; the header
(Name / Period / Assignment) costs 1 point when it's missing. **HAND GRADE** in the notes means the code didn't compile; a point the grader couldn't
finish shows **?** for you to check. Style issues are listed but not scored. Copy for Canvas, correction sheets, the class summary, Export CSV and
Email students work as for any other assignment.

### FRQ Writer submissions (in-class FRQs)

You don't need a Canvas zip for FRQs written in the FRQ Writer:

1. In the Submissions Google Sheet: **File → Download → Comma-separated values**.
2. Pick the FRQ from the FRQ list and drop the `.csv` in the drop box (with an FRQ picked, it takes the FRQ Writer .csv or a Canvas .zip).
3. **Grade all.**

Each student's code for each part goes into the FRQ's starter file, with their Name and Period in the header, the same way
frq-grader's `writer_to_zip.py` does it (so the scores match). Rows for other FRQs in the same Sheet are skipped, and if a
student submitted twice, the last one is used, unless the later row is blank (an empty autosave), in which case their earlier
answer is kept. A student's own braces never stop the CSV from loading: a part with a missing or extra `}` still loads, and
auto-fix deals with it. One CSV can hold two questions (Unit 2: ParkingGarage and WaterBottle): grade
Q1, then pick Q2 from the list and the same CSV is used again. Which part fills which method comes from `writer_to_zip.py` in the
frq-grader zip, so after you add an FRQ there, load the zip again.

**Canvas grades and Email students** match FRQ Writer students to your gradebook export by the **Student ID** they signed in
with (the gradebook's SIS User ID / SIS Login ID, or the part of their email before the @). A student ID that isn't in the
gradebook shows as a problem to fix instead of being guessed. Rows from before the FRQ Writer asked for an ID are matched by
name when exactly one student fits. To fix one, pick the right student from the dropdown on that row (in Canvas grades or Email
students); the grader remembers the pick for that student ID on every FRQ, and **undo** takes it back.

### Class totals (for choosing the next quiz)

When every student has a ✓ or ✗ on every point, the grader saves how many earned each point to the **CSA Class Totals** Google
Sheet. Only counts are sent: no names, IDs or scores. Test students are left out, and it needs at least 5 students.

- **Set up once per computer:** click **Save class totals** and sign in with your Teacher Console email and passcode. The browser
  keeps a key that can only save class totals, not your passcode.
- After that it saves by itself, and updates the same rows if you change a mark. The line under the title says what happened.
- A smaller file (three make-ups, say) never replaces the whole class unless you click **Save class totals** and agree.
- The Sheet is written by the MCQ Exam script in frq-toolkit; its README covers that side.

### Auto-fix (code that doesn't compile because of small slips)

When an FRQ doesn't compile, the grader fixes the small slips the AP scoring guidelines don't take points off for (when the
intent is clear), compiles again, and tests every rubric point on the fixed code:

| Slip | Fixed to |
|---|---|
| a missing `;`, `)` or `]` | added where the compiler points |
| `elif` / `elseif` | `else if` |
| `=` in an `if` / `while` condition that isn't boolean | `==` |
| `string`, `system.out`, `Math.Max` … | `String`, `System.out`, `Math.max` … |
| a method or variable name with the wrong capitalization | the one declared name that differs only in capitalization |
| `.length()` on an array, `.length` on a String, `.length()` on an ArrayList | `.length`, `.length()`, `.size()` |
| a missing `}` where the indentation shows where the block ends | added at the end of the block's last line |
| FRQ Writer: the part's own method header typed again inside the part | commented out, with its `{` (the grader supplies the header) |
| FRQ Writer: a `}` with nothing left to close in that part | removed |
| FRQ Writer: a `}` missing at the end of a part | added where the indentation shows, else at the end of the part's last line |

A slip with more than one possible fix is left alone, so the code stays **Does not compile** and you hand grade it as before.
Fixes never add or move a line.

- The results table says **Compiles after auto-fix (n)**. In **Hand grade**, the fixed lines are marked in the code and listed at
  the top with the student's line and the fixed line; each point's automatic result says **after auto-fix**, and you can still
  change any of them.
- The student's feedback and correction sheet list each fix (for FRQ Writer submissions, as *Part a, line 2*), so they can make
  the change in their own code.
- Scores: these slips cost nothing, as on the AP exam. To take points off, set `frqAutoFixPenalty` (points per fix) and
  `frqAutoFixPenaltyMax` in `js/config.js`; `frqAutoFix: false` turns auto-fix off.
- Because of auto-fix, a student whose only problem is a slip now scores here what the desktop `grade_frq.py` would mark
  **HAND GRADE**.

### Hand grading

Most in-class code doesn't compile, so the automatic checks can't score it. **Hand grade** (next to Grade all, or in a student's
details) opens one student at a time: their code on the left, with the lines the compiler complained about marked, and every rubric
point on the right.

- **✓ Earned** or **✗ Not earned** for each point. Your mark replaces the automatic one; **Auto** puts the automatic result back.
- Type the reason the student will see. Reasons are saved for that rubric point, so next time it's one click (× forgets one).
  Picking a saved reason marks the point ✗.
- **Previous / Next** or the ← → keys move between students. With *Only students with untested points* ticked, students whose
  points were all tested automatically are skipped. **Y** / **N** marks the next untested point.
- Everything is saved as you go. The score, Copy for Canvas, correction sheets, the class summary, Canvas grades, Email students and
  Export CSV all use your marks, and the student's feedback shows each point you marked with your reason. **Regrade** keeps your
  marks; **Clear saved** removes them (it asks first).

After you change an FRQ in frq-grader, download the zip and load it again. `frq-test.html` checks that FRQ grading runs in this browser.
For checking graders on a computer with Java: `test/frq-node.mjs` (one FRQ, any student files), `test/frq-page-node.mjs` (the whole page path,
from the frq-grader zip and a Canvas zip), `test/auto-fix-node.mjs` (one case per kind of slip), `test/roster-match-node.mjs` (gradebook matching), `test/writer-braces-node.mjs` (missing / extra braces, a retyped header and a blank later row in an FRQ Writer CSV) and `test/writer-node.mjs` (an FRQ Writer CSV plus hand marks; `--compare` checks the
files against `writer_to_zip.py`).

## Good to know

- **Java 8 and newer Java.** Every program is compiled by Java 8 rules first, because that is the course version. If that fails, the grader tries Java 17 rules. A program that compiles there was written with newer Java (common for students who compete or copy from tutorials or AI): it is graded normally with **no penalty**, marked **JAVA 17** in the table, and the details, correction sheet and class summary list each newer feature with its line numbers and the Java 8 way to write it. To treat newer Java as a compile error instead, set `allowNewerJava: false` in `js/config.js`. Java 21 features (pattern matching in `switch`) still don't compile.
- **Network.** Java loads from `cjrtnc.leaningtech.com`. If the district filter blocks it, grade from home or your hotspot.
- **Speed.** The first compile after opening the page takes about 15 seconds while the compiler loads; after that each compile takes well under a second (the page keeps Java loaded with CheerpJ's library mode). If the status pill says **Java ready (slow mode)**, library mode didn't start and every compile takes about 15 seconds; reload the page.
- **Infinite loops.** A run is stopped after 8 seconds. CheerpJ can't interrupt a tight loop on its own, so before compiling, the grader adds a tiny time check inside every student loop (`cjgrader.LoopGuard.tick()`, on the same line, so line numbers don't change and students never see it). If a program still locks up the tab (for example, endless recursion that takes a long time to overflow), reload: that student is marked **CHECK** and the rest continue.
- **Loose files or a folder.** The drop box also takes one student's files without a zip: select their `.java` files (plus any screenshots), drop their folder, or click **choose a folder**. A folder's name becomes the student's name; files picked on their own show as "Student". A folder holding several student folders is graded as one student per folder.
- **Matching loose files to the roster.** Loose files have no Canvas ID in their names, so once a roster is loaded (in **Email students** or **Canvas grades**), the grader matches them by the **Name** line in the header (`Maria Garcia`, `Garcia, Maria`, a middle name left off), or by a folder name like `MariaGarcia`. Only an exact fit to one student counts. The row then shows the roster name and *Matched by the header name · change*. With no match, the row shows a **Pick the student…** dropdown; your pick is remembered for those exact files, and **undo** clears it. Matched students get the roster's email and period, and are included in Canvas grades.
- **Canvas file names.** Resubmitted files like `Main-1.java` are renamed back to the class name before compiling. A student's own `.zip` inside the Canvas zip is opened too.
- **Student names** come from Canvas file names, which join last and first name (`Smithjordan`).

## Credits

Java runs in the browser with [CheerpJ](https://cheerpj.com), used under the free CheerpJ Community Licence for non-commercial education. Java runs on CheerpJ's Java 17. The compiler is the Eclipse Compiler for Java (`lib/ecj-3.36.0.jar`, Eclipse Public License 2.0), because CheerpJ's Java 17 has no javac; `lib/java8-api.jar` and `lib/java17-api.jar` hold Java's class signatures, built from OpenJDK's `ct.sym` (GPLv2 with the Classpath Exception). Zip reading by [JSZip](https://stuk.github.io/jszip/) (MIT). PDFs by [jsPDF](https://github.com/parallax/jsPDF) (MIT).
