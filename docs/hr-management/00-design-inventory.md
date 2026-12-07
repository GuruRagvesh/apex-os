# HR Management designs: what each screen shows (extracted from the owner's HTML, sample numbers ignored)

Source files: `C:\Users\gurur\Downloads\hr-people (1).html`, `hr-attendance.html`, `hr-assets.html`, `my-assets-employee.html` (same code as hr-assets, opens on the employee screen). `asset-forms.html` (older, reference only) is not on this machine.

Sidebar in every design: **Dashboards** → HR Management (People · Attendance · Assets); Work and Productivity, Team, Leadership, Data Health (greyed). Shared filter row: date pop-up (Quick pick, From–To, default "This financial year Apr – Nov 2026"), Department, a tab-specific filter, Reset.

## People (`hr-people.html`)
Filters: Dates · Department · Employment type (Full time, Probation, Intern, Serving notice) · (Search in People list) · Reset.

KPIs (8):
1. **Headcount**: employees on the last day of the selected dates, interns included.
2. **Employment mix**: Full time / Probation / Intern / Serving notice; adds up to headcount (serving notice taken out of full time).
3. **Gender mix**: share of headcount by profile gender (Women, Men, Non-binary).
4. **Attrition**: leavers in the dates ÷ average headcount over them; flag when the last 12 months pass 15% (level to be agreed).
5. **Average tenure**: average time since each current employee started; median and longest.
6. **Average age**: from date of birth; profiles without one left out (count shown); largest age group.
7. **New joiners**: employees with under 6 months tenure; % of headcount.
8. **Net change**: joined minus left in the dates.

Panels and charts:
- **Upcoming events · next 30 days** (always from today): Birthday (day and month only), Joining, Work anniversary, Probation ends, Last working day. Chips with counts (click to filter) and a table.
- **Team make-up**: Headcount by department split by employment type · Age groups (average age; people without DOB not shown) · Gender by department (departments under 5 hidden) · Tenure and age by department (dashed company average).
- **Movement**: Joined and left by month (switches to quarters over 15 months) · Joined and left by department · When people leave (heat map, people who left per month, every year).
- **People list**: tabs "Joined, left or leaving" / "Everyone"; columns Name, Department, Type, Joined, Last day, Status, Tenure; CSV.

## Attendance (`hr-attendance.html`)
Filters: Dates · Department · Employment type · Search · Reset. Three words everywhere: **Paid leave** (approved, salary not cut) · **Unpaid leave** (approved, salary cut) · **No-show** (didn't come, no approved leave). Holidays and weekly offs never counted. Shifts 9:30–18:30 and 10:30–19:30; weekly off Sunday, 2nd and 4th Saturday.

KPIs (8, in 3 groups):
- Presence: **Attendance** (days in ÷ working days; WFH counts as in, half day as half; target 90%) · **On time** (days in punched before shift start + grace) · **Short hours** (days in with under 9 hours worked, all sessions added; average hours a day).
- Away: **Leave days per person** (approved leave days ÷ people; paid/unpaid) · **No-shows** (working days not in, no approved leave; last 6 months line).
- Process: **Unresolved attendance** (days in whose record is not final: missing punch-in/out or undecided correction) · **Decisions waiting** (requests waiting for HR or a manager; oldest; red over 3 days) · **Ready for salary** (share of this month's working days that are final; Accounts closes at 100%).

Views:
1. **Attendance analytics**: Attendance by month (axis from 80%, red under 90%, hollow = month not closed) · Leave and no-shows by month · Attendance and leave by department (100% of working days) · By gender (HR and admins only; groups under 5 hidden) · By employment type (attendance, leave, no-shows, lateness per person) · Leave by reason (reasons are free text today: to confirm) · Leave reasons by employee · Missing punches by month (in / out) · Corrections by type · **Who stands out** (top 5 per measure, HR/admin only).
2. **Daily register**: day stepper; tiles Expected, Present, Came late, Work from home, On leave, No-show, Missing punch-out; table Employee, Department, Shift, Status, First in, Last out, Sessions, Session times, Worked, Where, Note; **Download Excel / PDF** (day report, new).
3. **Requests**: every leave, correction and work-from-home request with how long it has waited; filters dates (All/7/30/90 days), My team/All, Pending/Approved/Rejected, type (Corrections, Leave, Work from home); actions **Approve · Reject (reason required) · Transfer to…** (calls the existing console actions).
4. **Monthly register**: Summary and Day-by-day; day codes P Present, W Work from home, ½ Half day, L Paid leave, U Unpaid leave, **N No-show**, ? Unresolved, H Holiday, – Weekly off; columns Employee, Working days, Present, of which WFH, Half days, Paid leave, Unpaid leave, No-show, Unresolved, Late days, Below 9 hours, Holidays, Weekly offs, Payable days, Attendance %, Paid leave left; provisional banner; **Download monthly report** (existing endpoint). Payable days = working days − no-shows − unpaid leave − half of half days + holidays + weekly offs (to confirm against payroll).

## Assets (`hr-assets.html`)
Filters: Dates · Department · Asset type (Laptop, Phone, SIM, Monitor, Accessory) · per brief also Category, Company, Model, Status (Working / Spare / In repair / Damaged / Missing / With leavers), Owned or rented, Year added, Warranty, Age, Search; click-to-filter with chips.

KPIs (8):
- What we have · today: **Total assets** (owned and rented, retired not counted) · **In use** (% given to a current employee) · **Spare** (in office, not given; vs joiners next 30 days).
- Health · today: **Needs attention** (in repair, damaged, missing, with a leaver; red if any missing or a repair out > 14 days) · **Health rate** (working or spare ÷ all) · **Unassigned 90+ days**.
- Money: **Monthly rent** (this month; 6-month bars) · **Repair cost** (in dates; by month).

Asset analytics: Next 30 days (incl. Returns due, Rent renewals) · Inventory: Assets by type (box chart), Condition by type · Allocation: Assets by department (total, per person), Condition by department, Asset allocation by employee, Available inventory (Ready to give / Check first) · Health: Health by company (brand), Repair rate by company, Assets needing attention, Repair incidents by month, Age profile by type (<1y…4+y, Unknown), Repairs per 10 by age, Repairs by problem, Right laptop for the job (people on a slower laptop) · Configuration: Configuration explorer, Common configurations, Configuration sheet · Lifecycle: Came in and left by year (Bought / Rented / Left), Why items left, Given out and returned by month · Money: Value by category (bought value, rent a year), Rent by month (laptops / other), Rent vs buying, By vendor, Handled by admin (taken back, repairs logged) · Records: One item's story, Asset data completeness.

Asset register: By person / By asset; Needs attention / All items; CSV; Issue, Return, Repair form buttons; **Delete** with reason (Sold, Scrapped, Lost or stolen, Returned to rental vendor, Added by mistake): retires, history kept.

Requests and movements: Open requests (staged Approve/Reject → Mark ready → Handed over) · Asset forms (waiting for signatures; + New asset forms) · Recent movements · "Open employee page".

Add asset: Type or + New type (name, ID prefix, category: Computers, Displays, Peripherals, Accessories, Mobile & telecom, Furniture, Other; Has CPU/RAM/storage) · How many (1–50, auto IDs) · Brand/make, Model, Processor, Generation, RAM, Storage, OS · Owned or rented · Vendor · Price (₹ each) / Rent (₹ a month each) · Serial no. · Give to.

Asset forms builder: 1 What are we doing (Issue, Return, Transfer, Request new, Repair; company letterhead choice: TechnoEdge Learning Services India Pvt Ltd, VRN, Dot & Dash) · 2 Who (filters, select all shown) · 3 Who needs what (people × item types, spare counts, short-in-stock) · Fill asset IDs from spare stock · Preview (A4 on letterhead, one form per person) · Print forms / Save to Asset forms.

## My assets (`my-assets-employee.html`)
Raise a request (4 steps: kind → items → details → check and send with signature) · What I have (Report problem / Replace / Return) · My requests (tracker Submitted → Manager approved → HR approved → Ready to collect → Done / Not approved; Download form; Upload signed form; Cancel while Submitted). Request kinds include New item, Replacement, Repair or damage, Return, Give to a colleague, Lost or stolen (forms "ASSET REPLACEMENT REQUEST", "LOST OR STOLEN ASSET REPORT").
