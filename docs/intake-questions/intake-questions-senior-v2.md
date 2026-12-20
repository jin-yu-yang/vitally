# Tax Help Intake Form: Question Design (for Online Form)

> Source: IRS Form 13614-C (Rev. 10-2025, tax year 2025; Rev. 10-2026, tax year 2026 on) + Form 15080 (the same revisions)
> Tax year: `{taxYear}` (the case's season − 1)
> Every question includes: plain-English wording, Chinese wording, field ID, input type, and display conditions.

---

## Design Conventions (for developers)

- **Language level**: Short sentences, everyday words. When a technical term is unavoidable, explain it in parentheses or a Tip right after it.
- **One question per screen or per group**: Don't stack too much on one page.
- **Terms used in Chinese**: "IRS" is always written as "国税局（IRS）" the first time on each page, then "国税局". "Spouse" is always "您爱人".
- **"Who" multi-select questions**: Many questions ask "you or your spouse". The standard options are:
  - `me` (Me / 我自己)
  - `spouse` (My spouse / 我爱人), **shown only when married**
  - `none` (No one / 都没有), which clears the other two when selected
- **Every Yes/No question** has an extra option: `not_sure` (I'm not sure / 我不确定). The volunteer will confirm it in person.
- **Show if** = the question appears only when the condition is met.
- **Tax years** (a question or a line that only some tax years use; a range is `from YYYY`, `to YYYY` or `YYYY to YYYY`, inclusive (YYYY stands for a four-digit year; the build refuses a real year in this text); write the year itself as `{taxYear}` in the text, never a fixed year):
  - a question: a line `**Tax years** from YYYY` under its id line;
  - an option: the tag right after `- `, for example `- [tax years to YYYY] \`check\` Mail me a paper check`;
  - a tip or a line of page text: the tag right after `> `, for example `> [tax years from YYYY] Tip: …`;
  - a wording that differs by year: `> [tax years from YYYY] Wording: …`, beside the question's other wording (the ranges must not overlap);
  - in page text, a plain line that starts `- [tax years …]` is refused, because the builder would read it as an option's tag.
  Only top-level questions and their options carry ranges, not the fields of a group.
- **Upload**: The Tip names the document and says "You will upload it in the Documents step" ("them" when it lists more than one document) / "您将在「上传文件」步骤上传". All uploads happen in one place.
- Fields on the paper form marked "To be completed by certified volunteer" **do not appear on the public-facing form** (see the appendix).

---

## Section 0: Before You Start / 开始之前

**Page text (no input required):**

> Please have these ready:
> - Tax papers you got in the mail, like **W-2** (from your job), **1099**, **1098**, **1095**
> - **Social Security card** or **ITIN letter** for everyone on your tax return
> - **Photo ID** (like a driver's license) for you and your spouse
>
> You are responsible for the information on your tax return. Please answer honestly and completely.
> If you don't understand a question, choose "I'm not sure." A volunteer will help you.
>
> 请提前准备好：
> - 寄到您家的税表，比如 W-2（工作单位给的）、1099、1098、1095
> - 报税表上每个人的社安卡（Social Security card）或 ITIN 信
> - 您和您爱人带照片的身份证件（比如驾照）
>
> 报税表上的信息由您负责，请如实、完整地回答。
> 看不懂的问题可以选"我不确定"，志愿者会帮您。

To report unethical behavior by a volunteer: ts.voltax@irs.gov / 如果志愿者有不当行为，请发邮件举报：ts.voltax@irs.gov

**Q0.1** Do you want to use the senior version of this form? / 您想用长者版的表格吗？
`form_version` · Single choice · Optional
- `general` No, use the standard version / 不用，用标准版
- `senior` Yes, use the senior version / 要，用长者版
> Tip: You can change back any time with the Senior version switch at the top. Your answers are kept. / 您可以随时通过页面顶部的"长者版"开关改回，已填写的内容会保留。
> Note for developers: both versions use the same field IDs; only the wording changes. The standard version is the default.

**Q0.2** How would you like to get tax help? / 您希望以哪种方式获得报税帮助？
`service` · Single choice · Required
- `same_day` Same-day / 当天办理 · `drop_off` Drop-off / 送件办理 · `online` Online / 线上办理
> Note for developers: Q0.2–Q0.4 keep version 1's `service` and `language` answers; Q0.5–Q0.6 add the client's other languages (`language_also`), after the preferred one in Q0.3. The work board, Follow-ups and the case pool filter and display them. They are not on the paper form, and their wording is new: the group should review it (the Chinese especially).

**Q0.3** Preferred service language / 首选服务语言
`language` · Single choice · Required
- `english` English / 英语 · `cantonese` Cantonese / 粤语 · `mandarin` Mandarin / 普通话 · `other` Other / 其他

**Q0.4** Please specify / 请说明
`language_other` · Text · Optional
**Show if** `language = other`

**Q0.5** Any other languages we can help you in? / 我们还可以用哪些语言为您服务？
`language_also` · Multi-select · Optional
- `english` English / 英语 · `cantonese` Cantonese / 粤语 · `mandarin` Mandarin / 普通话 · `other` Other / 其他
> Tip: Choose all that apply. Leave this blank if only your preferred language works for you. / 可多选。如果只能使用首选语言，请留空。

**Q0.6** Please specify / 请说明
`language_also_other` · Text · Optional
**Show if** `language_also = other`

---

## Section 1: About You / 关于您

**Q1.1** What is your first name? / 您的名字（名）是什么？请只写"名"，不要写"姓"。
`tp_first_name` · Text · Required
> Tip: Write it the same way as on your Social Security card. / 拼写要和社安卡上的一模一样。

**Q1.2** What is your middle name? / 您的中间名是什么？
`tp_middle_name` · Text · Optional
> Tip: If you don't have a middle name, leave this empty. / 有就写，没有就空着。

**Q1.3** What is your last name? / 您的姓是什么？
`tp_last_name` · Text · Required
> Tip: Write it the same way as on your Social Security card. / 拼写要和社安卡上的一模一样。

**Q1.4** When were you born? / 您的出生日期是哪一天？
`tp_dob` · Date · Required
> Tip: Month / Day / Year. / 按 月/日/年 的顺序填写。

**Q1.5** What is your job? / 您做什么工作？
`tp_job_title` · Text · Required
> Tip: For example: cook, caregiver, delivery driver, student, retired, no job. / 比如：厨师、护工、外卖司机、学生、退休、没有工作。

**Q1.6** What is your phone number? / 您的电话号码是多少？
`tp_phone` · Phone · Required

**Q1.7** What is your email? (You can skip this.) / 您的电子邮箱是什么？（可以不填）
`email` · Email · Optional


**Q1.8** When is a good time for us to call you? / 什么时候给您打电话比较方便？
`best_contact_time` · Multi-select · Optional
- `weekday_morning` Weekday mornings / 平时上午 · `weekday_afternoon` Weekday afternoons / 平时下午 · `weekday_evening` Weekday evenings / 平时晚上 · `weekend` Weekends / 周末 · `any_time` Any time is fine / 什么时候都行
> Tip: Pick all the times that work for you. A volunteer may call you with a question. / 可以多选。志愿者可能会打电话问您问题。

**Q1.9** Anything else we should know? (You can skip this.) / 还有什么要告诉我们的吗？（可以不填）
`best_contact_note` · Text · Optional
> Tip: For example: after 6 PM, or call my daughter. / 比如：晚上 6 点以后，或者打给我女儿。
> Note for developers: not on the paper form (ViTally addition). The client, volunteers and admins can edit Q1.8–Q1.9.

---

## Section 2: Your Address / 您的地址

**Q2.1** What is your street address? / 您收信的地址是什么？（门牌号和街道名）
`addr_street` · Text · Required
> Tip: This is where you get your mail. Letters from the IRS will be sent here. / 请填您平时收信的地址，国税局（IRS）的信会寄到这里。

**Q2.2** Apartment number (if you have one) / 公寓号或房间号（没有就空着）
`addr_apt` · Text · Optional

**Q2.3** City / 您住在哪个城市？
`addr_city` · Text · Required

**Q2.4** State / 您住在哪个州？
`addr_state` · Text · Required
> Note for developers: the draft asked for a dropdown of US states. The catalogue has no list of states yet, so this is text until the group adds one.

**Q2.5** ZIP code / 您家的邮编是多少？（5 位数字）
`addr_zip` · ZIP · Required

---

## Section 3: Marriage / 婚姻状况

**Q3.1** On December 31, {taxYear}, were you… / 在 {taxYear} 年 12 月 31 日，您的婚姻状况是？
`marital_status` · Single choice · Required
- `never_married` Never married / 从来没结过婚
- `married` Married / 已婚
- `divorced` Divorced / 已离婚
- `separated` Legally separated, but not divorced / 法院判了分居，但还没离婚
- `widowed` My husband or wife died / 丧偶（爱人已去世）

> Tip: "Legally separated" means a court gave you a paper saying you are separated. Just living apart is not the same. / "法院判了分居"是指法院给了您一份正式的分居文件。只是平时不住在一起，不算。

**Q3.2** Were you still married on the last day of {taxYear} (December 31)? / 在 {taxYear} 年最后一天（12 月 31 日），您和您爱人还是夫妻吗？
`married_last_day` · Yes / No · Required
**Show if** `marital_status = married`

**Q3.3** From July 1 to December 31, {taxYear}, did you and your spouse live in different homes the whole time? / {taxYear} 年 7 月 1 日到 12 月 31 日，您和您爱人是不是一直分开住？
`lived_apart_last_6mo` · Yes / No · Required
**Show if** `marital_status = married`

**Q3.4** What date was your divorce made final? / 法院正式判您离婚是哪一天？
`divorce_date` · Date · Required
**Show if** `marital_status = divorced`
> Tip: This date is on your divorce papers from the court. / 请看法院离婚文件上的日期。

**Q3.5** What date did the court make your separation official? / 法院正式判您分居是哪一天？
`separation_date` · Date · Required
**Show if** `marital_status = separated`
> Tip: This date is on your court papers. / 请看法院分居文件上的日期。

**Q3.6** What year did your spouse die? / 您爱人是哪一年去世的？
`spouse_death_year` · Year 1900–{taxYear} · Required
**Show if** `marital_status = widowed`

---

## Section 4: About Your Spouse / 关于您爱人

> Note for developers: **Show this whole section if** rule `spouse_on_return` (married, or widowed with the spouse's death from {taxYear-2} to {taxYear}). Each question below carries its rule: the job title follows rule `joint_possible` (married, or a {taxYear} death), and the phone stays married only.

**Q4.1** Your spouse's first name / 您爱人的名字（名）是什么？请只写"名"，不要写"姓"。
`sp_first_name` · Text · Required
**Show if** rule `spouse_on_return`
> Tip: Write it the same way as on their Social Security card. / 拼写要和社安卡上的一模一样。

**Q4.2** Your spouse's middle name / 您爱人的中间名是什么？
`sp_middle_name` · Text · Optional
**Show if** rule `spouse_on_return`
> Tip: If your spouse doesn't have a middle name, leave this empty. / 有就写，没有就空着。

**Q4.3** Your spouse's last name / 您爱人姓什么？
`sp_last_name` · Text · Required
**Show if** rule `spouse_on_return`

**Q4.4** Your spouse's date of birth / 您爱人的出生日期是哪一天？
`sp_dob` · Date · Required
**Show if** rule `spouse_on_return`

**Q4.5** Your spouse's job / 您爱人做什么工作？
`sp_job_title` · Text · Required
**Show if** rule `joint_possible`
> Tip: For example: cook, caregiver, delivery driver, student, retired, no job. / 比如：厨师、护工、外卖司机、学生、退休、没有工作。

**Q4.6** Your spouse's phone number / 您爱人的电话号码是多少？
`sp_phone` · Phone · Optional
**Show if** `marital_status = married`

---

## Section 5: Your Situation in {taxYear} / 您 {taxYear} 年的情况

> Note for developers: Use the "Who" multi-select (Me / My spouse / No one) for Q5.3–Q5.9.

**Q5.1** In {taxYear}, did you live or work in 2 or more states? / {taxYear} 年，您有没有在两个或更多的州住过或工作过？
`multi_state` · Yes / No / Not sure · Required
> [tax years from 2026] Wording: In {taxYear}, did you live in 2 or more states? / {taxYear} 年，您有没有在两个或更多的州住过？
> [tax years to 2025] Tip: For example, you live in Pennsylvania but work in New Jersey. / 比如：您住在宾州，但在新泽西州上班。
> [tax years from 2026] Tip: For example, you moved from one state to another during the year. / 比如：这一年里，您从一个州搬到了另一个州。

**Q5.2** Can someone else (like a parent or grown child) list you or your spouse as a dependent on their tax return? / 有没有别人（比如您的父母或成年子女）报税时，会把您或您爱人写进他们的税表里，算作由他们养活的人？
`claimed_by_other` · Yes / No / Not sure · Required
> Not married: Can someone else (like a parent or grown child) list you as a dependent on their tax return? / 有没有别人（比如您的父母或成年子女）报税时，会把您写进他们的税表里，算作由他们养活的人？
> Tip: This often happens with students whose parents still support them. / 常见情况：父母还在供养的学生。

**Q5.3** Who is a U.S. citizen? / 您和您爱人，谁是美国公民？
`us_citizen` · Who (multi-select) · Required
> Not married: Are you a U.S. citizen? / 您是美国公民吗？

**Q5.4** Who was in the U.S. on a visa in {taxYear}? / {taxYear} 年，您和您爱人，谁是拿签证待在美国的？
`on_visa` · Who (multi-select) · Required
> Not married: Were you in the U.S. on a visa in {taxYear}? / {taxYear} 年，您是拿签证待在美国的吗？
> Tip: For example, a student visa or work visa. A green card is **NOT** a visa. / 比如学生签证、工作签证。**有绿卡不算签证，请不要选。**

**Q5.5** Who was a full-time student in {taxYear}? / {taxYear} 年，您和您爱人，谁至少有 5 个月是学校认定的全日制学生？
`fulltime_student` · Who (multi-select) · Required
> Not married: Were you a full-time student in {taxYear}? / {taxYear} 年，您有没有至少 5 个月是学校认定的全日制学生？

**Q5.6** Who is legally blind? / 您和您爱人，谁有医生证明是法定失明？
`legally_blind` · Who (multi-select) · Required
> Not married: Are you legally blind? / 您有医生证明是法定失明吗？
> Tip: A doctor said you cannot see well even with glasses. / 意思是：医生证明戴眼镜也看不清楚。

**Q5.7** Who is totally and permanently disabled? / 您和您爱人，谁是完全并且永久残疾？
`disabled` · Who (multi-select) · Required
> Not married: Are you totally and permanently disabled? / 您是完全并且永久残疾吗？
> Tip: A doctor said you cannot work because of a health problem that will last at least 1 year or forever. / 意思是：医生证明因为身体问题不能工作，而且至少会持续一年或一辈子。

**Q5.8** Who got an Identity Protection PIN (IP PIN) from the IRS? / 您和您爱人，谁收到过国税局（IRS）寄来的 6 位数字号码，叫"身份保护码"（IP PIN）？
`ippin` · Who (multi-select) · Required
> Not married: Did you get an Identity Protection PIN (IP PIN) from the IRS? / 您收到过国税局（IRS）寄来的 6 位数字号码，叫"身份保护码"（IP PIN）吗？
> Tip: The IRS sends a new one each year, often after identity theft. You may also have signed up for it yourself. If you have one, bring this year's letter (CP01A) or a screenshot from your IRS online account. You will upload it in the Documents step. / 这个号码通常是身份被盗用后国税局寄来的，也可能是您自己申请的，**每年都会换一个新的**。如果有，请准备今年收到的那封信（CP01A）或国税局网上账户的截图。您将在「上传文件」步骤上传。

**Q5.9** Who owned or held any digital money (like Bitcoin or other crypto) in {taxYear}? / {taxYear} 年，您和您爱人，谁拥有过数字货币（比如比特币、以太坊、狗狗币）？
`digital_assets` · Who (multi-select) · Required
> Not married: Did you own or hold any digital money (like Bitcoin or other crypto) in {taxYear}? / {taxYear} 年，您拥有过数字货币（比如比特币、以太坊、狗狗币）吗？

---

## Section 6: People Who Live With You or That You Support / 和您同住的人，或您出钱养的人

**Intro text:**
> Tell us about **everyone who lived with you in {taxYear}** (not your spouse).
> Also tell us about **anyone you gave money to for living costs**, even if they did not live with you.
> For example: your children, your parents, other family members.
>
> 请告诉我们 {taxYear} 年和您住在一起的所有人（您爱人除外），以及虽然不住在一起、但您出钱养的人。
> 比如：您的孩子、父母、其他家人。

**Intro text (not married):**
> Tell us about **everyone who lived with you in {taxYear}**.
> Also tell us about **anyone you gave money to for living costs**, even if they did not live with you.
> For example: your children, your parents, other family members.
>
> 请告诉我们 {taxYear} 年和您住在一起的所有人，以及虽然不住在一起、但您出钱养的人。
> 比如：您的孩子、父母、其他家人。

**Q6.0** Did anyone live with you or depend on you for money in {taxYear}? / {taxYear} 年，有没有人和您住在一起，或者靠您出钱生活？
`has_household_members` · Yes / No · Required

**Q6.G** People in your household / 家庭成员
`hh` · Group · Required
**Show if** `has_household_members = yes`
> Note for developers: Repeatable group "Add a person / 添加一个人" (the paper form has 4 rows; the online form can allow more). For each person:

**Q6.0m** Person id / 成员编号
`hh[i].member_id` · Hidden id · Optional
> Note for developers: never shown. "Add a person" generates it (32 lowercase hex characters); the server refuses a member without one.

**Q6.1** First name / 这个人的名字（名）
`hh[i].first_name` · Text · Required

**Q6.1a** Middle name / 这个人的中间名
`hh[i].middle_name` · Text · Optional
> Tip: If this person doesn't have a middle name, leave this empty. / 有就写，没有就空着。

**Q6.1b** Last name / 这个人的姓
`hh[i].last_name` · Text · Required
> Note for developers: Split into two boxes so people don't mix up first and last name. / 例：张三 → 名填 San，姓填 Zhang。

**Q6.2** Date of birth / 这个人的出生日期
`hh[i].dob` · Date · Required

**Q6.3** How is this person related to you? / 这个人和您是什么关系？
`hh[i].relationship` · Single choice · Required
- `son_daughter` Son / Daughter / 儿子/女儿
- `stepchild` Stepchild / 继子女
- `foster_child` Foster child / 寄养的孩子
- `grandchild` Grandchild / 孙子女/外孙子女
- `sibling` Brother / Sister / 兄弟姐妹
- `niece_nephew` Niece / Nephew / 侄子女/外甥子女
- `parent` Parent / 父母
- `grandparent` Grandparent / 祖父母/外祖父母
- `other_relative` Other relative / 其他亲戚
- `none` Not related / 不是亲戚

**Q6.4** How many months did this person live in your home in {taxYear}? / {taxYear} 年，这个人在您家住了几个月？
`hh[i].months_lived` · Number 0–12 · Required
> Tip: If they were born in {taxYear} and lived with you since birth, choose 12. / 如果是 {taxYear} 年出生、一出生就和您住在一起，请选 12。

**Q6.5** Was this person married on December 31, {taxYear}? / 在 {taxYear} 年 12 月 31 日，这个人结婚了吗？
`hh[i].married` · Single choice · Required
- `married` Yes (Married) / 已婚
- `single` No (Single) / 未婚

**Q6.6** Is this person a U.S. citizen? / 这个人是美国公民吗？
`hh[i].us_citizen` · Yes / No / Not sure · Required

**Q6.7** In {taxYear}, did this person live in the U.S., Canada, or Mexico? / {taxYear} 年，这个人是住在美国、加拿大或墨西哥吗？
`hh[i].resident_na` · Yes / No / Not sure · Required

**Q6.8** Was this person a full-time student in {taxYear}? / {taxYear} 年，这个人有没有至少 5 个月是学校认定的全日制学生？
`hh[i].fulltime_student` · Yes / No / Not sure · Required

**Q6.9** Is this person totally and permanently disabled? / 这个人是完全并且永久残疾吗？
`hh[i].disabled` · Yes / No / Not sure · Required

**Q6.10** Did this person get an IP PIN from the IRS? / 这个人有没有收到过国税局寄来的 6 位数字"身份保护码"（IP PIN）？
`hh[i].ippin` · Yes / No / Not sure · Required
> Tip: If yes, bring this year's IP PIN letter (CP01A). You will upload it in the Documents step. / 如有，请准备今年的通知信（CP01A）。您将在「上传文件」步骤上传。

---

## Section 7: Your Refund or Payment / 退税或补税

**Q7.1** If you get money back (a refund), how do you want to get it? / 如果报完税，国税局要退钱给您，您想怎么收到这笔钱？
`refund_method` · Single choice · Required
- `direct_deposit` Put it straight into my bank account / 直接存进我的银行账户（最快）
- [tax years to 2025] `check` Mail me a paper check / 寄一张支票给我
- `split` Split it into more than one bank account / 分开存进几个银行账户
- `other` Other / 其他方法

> Tip (show if `refund_method ≠ check` AND `refund_method ≠ other`): Please have your bank routing number and account number ready. A blank check works. / 请准备好银行的路由号码和账户号码，一张空白支票上就有。

**Q7.1a** Please tell us more / 请告诉我们您想用什么方法收钱
`refund_method_other` · Text · Optional
**Show if** `refund_method = other`

**Q7.2** If you owe money, how do you want to pay? / 如果报完税发现您还要补交钱，您想怎么付？
`payment_method` · Single choice · Required
- `bank_account` Take it from my bank account / 直接从我的银行账户扣
- [tax years to 2025] `direct_pay` I will pay online at IRS.gov (Direct Pay) / 我自己上国税局网站（IRS.gov）付
- [tax years to 2025] `installment` Pay a little each month (payment plan) / 每个月付一点，分期付完
- [tax years to 2025] `mail` Mail a payment to the IRS / 寄支票给国税局
- [tax years from 2026] `other` Other / 其他方法

**Q7.2a** Please tell us more / 请告诉我们您想用什么方法付款
`payment_method_other` · Text · Optional
**Tax years** from 2026
**Show if** `payment_method = other`

---

## Section 8: Language and Election Fund / 语言和总统选举基金

**Q8.1** Do you want letters from the IRS in a language other than English? / 您希望国税局（IRS）用英语以外的语言给您写信吗？
`irs_language_pref` · Who (multi-select) · Required

**Q8.2** Which language? / 什么语言？
`irs_language` · Text · Optional
**Show if** `irs_language_pref ≠ none`
> Note for developers: the draft said "Dropdown / Text". It is text until the group lists the languages.

**Q8.3** Do you want $3 to go to the Presidential Election Campaign Fund? / 您愿意让国税局把 3 美元拨给总统选举基金吗？
`pecf` · Who (multi-select) · Required
> Tip: **This will NOT change your tax or your refund.** It only decides where $3 of government money goes. / **您不用多付钱，您的税和退税也不会变。**这只是决定政府的 3 美元用在哪里。

---

## Section 9: Money You Got in {taxYear} (Income) / 您 {taxYear} 年收到的钱（收入）

> Note for developers: Each item below is Yes / No / Not sure. Some items have follow-up questions.

**Q9.1** Pay from a job (part-time or full-time) / 上班的工资（兼职或全职）
`inc_wages` · Yes / No / Not sure · Required
> Tip: You usually get a **W-2** form from your employer. / 一般会从工作单位收到 **W-2** 表。

**Q9.1a** How many jobs did you and your spouse have in {taxYear}? / {taxYear} 年，您和您爱人一共做了几份工作？
`inc_wages_job_count` · Number · Optional
> Not married: How many jobs did you have in {taxYear}? / {taxYear} 年，您一共做了几份工作？
**Show if** `inc_wages = yes`
> Tip: Usually one W-2 for each job. / 一般一份工作一张 W-2，有几张 W-2 就填几。

**Q9.2** Tips (extra money from customers) / 小费（客人额外给的钱）
`inc_tips` · Yes / No / Not sure · Required
> Tip: All tips count as income, including cash tips. Some tips may lower your tax starting in 2025. You will upload your tip records (your tip log, or the tip page of your app's tax summary) in the Documents step. / 所有小费都要报，包括现金小费。从 2025 年起，部分小费可能可以减税。您将在「上传文件」步骤上传小费记录（自己记的小费账，或平台年度报税摘要中的小费页）。

**Q9.3** Money from a retirement account, pension, or annuity / 从退休账户、养老金或年金拿到的钱
`inc_retirement` · Yes / No / Not sure · Required
> Tip: Like a 401(k) or IRA. You usually get a **1099-R** form. / 比如 401(k) 或 IRA。一般会收到 **1099-R** 表。

**Q9.4** Disability payments (from insurance or workers' compensation) / 残障补助（保险公司给的，或工伤赔偿）
`inc_disability` · Yes / No / Not sure · Required
> Tip: W-2 or 1099-R for disability pay, or the benefit letter. You will upload it in the Documents step. / 残障补助的 W-2、1099-R 或补助通知信。您将在「上传文件」步骤上传。

**Q9.5** Social Security or Railroad Retirement money / 社安金（Social Security）或铁路退休金
`inc_social_security` · Yes / No / Not sure · Required
> Tip: You get an **SSA-1099** or **RRB-1099** form. / 会收到 **SSA-1099** 或 **RRB-1099** 表。

**Q9.6** Unemployment money / 失业金
`inc_unemployment` · Yes / No / Not sure · Required
> Tip: You get a **1099-G** form. / 会收到 **1099-G** 表。

**Q9.7** A refund of state or local income tax / 州税或市税的退税
`inc_state_refund` · Yes / No / Not sure · Required
> Tip: Money your state or city gave back to you from last year's taxes. / 就是州政府或市政府退给您的去年的税。
> Tip: 1099-G for the state or city tax refund. You will upload it in the Documents step. / 州或市退税 1099-G。您将在「上传文件」步骤上传。

**Q9.8** Interest or dividends (from a bank account, bonds, stocks, etc.) / 银行利息或股票分红（银行账户、债券、股票等）
`inc_interest_div` · Yes / No / Not sure · Required
> Tip: You get a **1099-INT** or **1099-DIV** form. / 会收到 **1099-INT** 或 **1099-DIV** 表。

**Q9.9** You sold stocks, bonds, or real estate (land or buildings) / 卖了股票、债券或房地产（房子、土地）
`inc_sale_assets` · Yes / No / Not sure · Required
> Tip: You usually get a **1099-B** form. Document: the 1099-B and your full broker statement (and a 1099-S if you sold real estate). You will upload them in the Documents step. / 一般会收到 **1099-B** 表。文件：1099-B 及完整的证券公司对账单（如果卖的是房地产，还有 1099-S）。您将在「上传文件」步骤上传。

**Q9.9a** Did last year's tax return show a loss from selling these? / 去年的报税表上，有没有这类买卖亏钱的记录？
`inc_sale_assets_prior_loss` · Yes / No / Not sure · Required
**Show if** `inc_sale_assets = yes`

**Q9.10** Alimony (money from a former spouse, NOT child support) / 赡养费（前夫或前妻给您的钱，**不包括**孩子的抚养费）
`inc_alimony` · Yes / No / Not sure · Required
> Tip: Divorce or separation agreement: the page with the date and the alimony terms. You will upload it in the Documents step. / 离婚或分居协议中写有日期和赡养费条款的页面。您将在「上传文件」步骤上传。

**Q9.11** You rented out your house or a room in your house / 把您的房子或房间租给别人
`inc_rental_home` · Yes / No / Not sure · Required
> Tip: Rent records (income and costs), and any 1099-MISC or 1099-K for rent. You will upload them in the Documents step. / 租金收支记录，以及租金相关的 1099-MISC 或 1099-K。您将在「上传文件」步骤上传。

**Q9.11a** Did you also live in that home, AND rent it out for less than 15 days in {taxYear}? / 这个房子您自己也住，而且 {taxYear} 年一共租出去不到 15 天吗？
`inc_rental_home_under15` · Yes / No / Not sure · Required
**Show if** `inc_rental_home = yes`

**Q9.12** You rented out your things (like a car) / 把您的东西租给别人（比如汽车、工具）
`inc_rental_property` · Yes / No / Not sure · Required
> Tip: Rent records and any 1099-MISC or 1099-K. You will upload them in the Documents step. / 出租记录及 1099-MISC 或 1099-K。您将在「上传文件」步骤上传。

**Q9.13** Gambling or lottery winnings / 赌博赢的钱或彩票中奖
`inc_gambling` · Yes / No / Not sure · Required
> Tip: You may get a **W-2G** form. / 可能会收到 **W-2G** 表。

**Q9.14** Money from contract work or your own business (self-employed) / 打零工、合同工或自己做生意的收入
`inc_self_employed` · Yes / No / Not sure · Required
> [tax years to 2025] Tip: For example: delivery or rideshare apps, cleaning houses, selling things. You may get a **1099-NEC**, **1099-MISC**, or **1099-K** form. If you drive or deliver with an app, also upload the app's yearly tax summary. / 比如：送外卖、开 Uber/Lyft、帮人打扫、卖东西。可能会收到 **1099-NEC**、**1099-MISC** 或 **1099-K** 表。如果您开网约车或送外卖，也请上传平台的年度报税摘要。
> [tax years from 2026] Tip: For example: delivery or rideshare apps, cleaning houses, selling things. You may get a **1099-NEC**, **1099-MISC**, or **1099-K** form. / 比如：送外卖、开 Uber/Lyft、帮人打扫、卖东西。可能会收到 **1099-NEC**、**1099-MISC** 或 **1099-K** 表。

**Q9.14a** Did last year's tax return show a loss from this work? / 去年的报税表上，这份工作有没有亏钱的记录？
`inc_self_employed_prior_loss` · Yes / No / Not sure · Required
**Show if** `inc_self_employed = yes`

**Q9.14b** Did you make money through an app, like driving people or delivering food or groceries? / 您有没有通过手机平台赚钱，比如开网约车、送外卖或送菜？
`inc_gig` · Yes / No / Not sure · Required
**Tax years** from 2026
**Show if** `inc_self_employed = yes`
> Tip: Please also upload the app's yearly tax summary. You will upload it in the Documents step. / 也请上传平台的年度报税摘要。您将在「上传文件」步骤上传。

**Q9.15** Any other money? (Cash payments, jury duty, prizes, digital money, royalties, union strike pay, etc.) / 还有其他收入吗？（比如：现金收入、做陪审员的钱、中奖或比赛奖金、数字货币、版税、工会罢工补助）
`inc_other` · Yes / No / Not sure · Required
> Tip: Any form or statement for this income (for example, 1099-MISC, a jury duty pay letter, a union strike pay statement). You will upload it in the Documents step. / 该收入的任何税表或证明（如 1099-MISC、陪审报酬通知、工会罢工补助证明）。您将在「上传文件」步骤上传。

**Q9.15a** Please tell us what kind of money / 请说明是什么收入
`inc_other_desc` · Text · Optional
**Show if** `inc_other = yes`

---

## Section 10: Money You Spent in {taxYear} (Expenses) / 您 {taxYear} 年花的钱（开销）

### Part A: Big Expenses (these may lower your tax) / 第一部分：大笔开销（可能可以减税）

> Note for developers: Each item is Yes / No / Not sure.

**Q10.1** Interest on a home loan (mortgage) / 房贷利息
`exp_mortgage_interest` · Yes / No / Not sure · Required
> Tip: You get a **1098** form from your bank. / 银行会寄 **1098** 表给您。

**Q10.2** Taxes you paid: state, local, property (real estate), sales tax, etc. / 您交过的税：州税、地方税、房产税、消费税等
`exp_taxes` · Yes / No / Not sure · Required
> Tip: Property tax bill or receipt; receipts for large purchases with sales tax (for example, a car). You will upload them in the Documents step. / 房产税单或收据；大额消费的销售税收据（如买车）。您将在「上传文件」步骤上传。

**Q10.3** Medical, dental, or medicine costs / 看病、看牙或买药的钱
`exp_medical` · Yes / No / Not sure · Required
> Tip: Medical, dental, and prescription receipts, or a yearly summary from the pharmacy or insurer. You will upload them in the Documents step. / 医疗、牙科、处方药收据，或药房/保险公司的年度汇总。您将在「上传文件」步骤上传。

**Q10.4** Gifts to church or charity / 捐给教会或慈善机构的钱或东西
`exp_charity` · Yes / No / Not sure · Required
> Tip: Donation receipts or thank-you letters. You will upload them in the Documents step. / 捐款收据或感谢信。您将在「上传文件」步骤上传。

### Part B: Other Expenses / 第二部分：其他开销

**Q10.5** Interest on a student loan / 学生贷款的利息
`exp_student_loan` · Yes / No / Not sure · Required
> Tip: You get a **1098-E** form. / 会收到 **1098-E** 表。

**Q10.6** Child care or care for a family member so you could work / 为了去上班，付钱请人照顾孩子或家人
`exp_dependent_care` · Yes / No / Not sure · Required
> Tip: Please have the care provider's name, address, and tax ID number. / 请准备好托儿所或照顾者的名字、地址和税号。

**Q10.7** Money you put into a retirement account (IRA, 401(k), etc.) / 存进退休账户的钱（IRA、401(k) 等）
`exp_retirement_contrib` · Yes / No / Not sure · Required
> Tip: IRA contribution statement or receipt (Form 5498 if you have it). You will upload it in the Documents step. / IRA 供款证明或收据（如有 5498 表）。您将在「上传文件」步骤上传。

**Q10.8** School supplies you bought as a teacher, teacher's aide, or other school worker / 您是老师、助教或其他学校员工，自己掏钱买的教学用品
`exp_educator` · Yes / No / Not sure · Required
> Tip: Receipts for classroom supplies. You will upload it in the Documents step. / 教学用品收据。您将在「上传文件」步骤上传。

**Q10.9** Alimony you paid (NOT child support) / 您付给前夫或前妻的赡养费（**不包括**孩子的抚养费）
`exp_alimony_paid` · Yes / No / Not sure · Required
> Tip: Please have your former spouse's Social Security number. / 请准备好前夫或前妻的社安号码。

---

## Section 11: Things That Happened in {taxYear} / {taxYear} 年发生的事

> Note for developers: Each item is Yes / No / Not sure.

**Q11.1** You or someone in your family took classes (college, trade school, job training, etc.) / 您或家人上过课（大学、职业学校、工作培训等）
`evt_education` · Yes / No / Not sure · Required
> Tip: Form **1098-T** for each student, plus tuition, fee, and book receipts and any scholarship letter (and a 1099-Q if a 529 plan paid). You will upload them in the Documents step. / 每位学生的 **1098-T** 表，以及学费、杂费、书费收据和奖学金信（如由 529 计划支付，还有 1099-Q）。您将在「上传文件」步骤上传。

**Q11.2** You sold a home / 您卖了房子
`evt_sold_home` · Yes / No / Not sure · Required
> Tip: 1099-S and the closing statements for the sale and for the original purchase. You will upload them in the Documents step. / 1099-S，以及卖房和当初买房的交割文件。您将在「上传文件」步骤上传。

**Q11.3** You had a Health Savings Account (HSA) / 您有健康储蓄账户（HSA）
`evt_hsa` · Yes / No / Not sure · Required
> Tip: A special bank account used only for medical costs. / 这是一种专门用来付医疗费的账户。
> Tip: 1099-SA and 5498-SA. You will upload them in the Documents step. / 1099-SA 和 5498-SA。您将在「上传文件」步骤上传。

**Q11.4** You bought health insurance from the Marketplace (HealthCare.gov or your state's site) / {taxYear} 年，您有没有在政府医保网站上买医疗保险（HealthCare.gov 或州政府的网站，俗称"奥巴马保险"）？
`evt_marketplace` · Yes / No / Not sure · Required
> Tip: Every **1095-A** form you got. Medicaid and Medicare do NOT count. You will upload them in the Documents step. / 收到的所有 **1095-A** 表。白卡（Medicaid）和红蓝卡（Medicare）不算。您将在「上传文件」步骤上传。

**Q11.5** You bought and installed energy-saving items for your home (windows, furnace, insulation, etc.) / 您买了并安装了节能的家居设备（窗户、暖气炉、隔热材料等）
`evt_energy` · Yes / No / Not sure · Required
**Tax years** to 2025
> Tip: Receipts or invoices showing each item, its cost, the labor cost (if listed separately), and the install date; the Qualified Manufacturer ID (QMID) for each item; any rebate or subsidy letter; the home energy audit report, if you had one. You will upload them in the Documents step. / 每项设备的收据或发票（含金额、单列的安装人工费、安装日期）；每项设备的制造商识别号（QMID）；任何返利或补贴证明；如做过家庭能源审计，请上传审计报告。您将在「上传文件」步骤上传。

**Q11.6** Other (for example: bought a new car) / 其他事情（比如买了新车）
`evt_other` · Yes / No / Not sure · Required
> [tax years from 2026] Wording: You bought a new car / 您买了新车

**Q11.6a** Please tell us what happened / 请说明发生了什么
`evt_other_desc` · Text · Optional
**Show if** `evt_other = yes`
> Tip: If you bought a new car with a loan, please give us the VIN (the car's 17-digit ID number). / 如果您是贷款买的新车，请提供车辆识别号码（VIN，17 位），在购车合同或车辆登记卡上可以找到。

**Q11.7** A lender forgave or canceled some of your debt (credit card, home loan, etc.) / 银行或贷款公司有没有免掉您欠的一部分或全部钱，您不用再还了？（比如信用卡欠款和解、房子被银行收回）
`evt_debt_canceled` · Yes / No / Not sure · Required
> Tip: You may get a **1099-C** or **1099-A** form. / 可能会收到 **1099-C** 或 **1099-A** 表。

**Q11.8** You lost property or money because of a disaster the government declared (flood, hurricane, fire, etc.) / 因为政府宣布的灾害（洪水、飓风、火灾等）损失了财产或钱
`evt_disaster` · Yes / No / Not sure · Required
> Tip: FEMA or insurance papers, and records of the loss. You will upload them in the Documents step. / FEMA 或保险理赔文件，以及损失记录。您将在「上传文件」步骤上传。

**Q11.9** In the past, did the IRS say no to a tax credit you asked for? (like Earned Income Credit, Child Tax Credit, or American Opportunity Credit) / 以前国税局有没有拒绝过您申请的税务补助？（比如低收入补助 EITC、儿童税务补助 CTC、大学学费补助 AOTC）
`evt_credit_disallowed` · Yes / No / Not sure · Required
> Tip: The IRS letter that denied the credit. You will upload it in the Documents step. / 国税局拒绝抵免的信。您将在「上传文件」步骤上传。

**Q11.10** Did you get any letter or bill from the IRS? / 您有没有收到过国税局的信或账单？
`evt_irs_letter` · Yes / No / Not sure · Required
> Tip: Each IRS letter or bill. You will upload them in the Documents step. / 每一封国税局信件或账单。您将在「上传文件」步骤上传。

**Q11.11** Did you pay tax early during the year (estimated tax), or put last year's refund toward {taxYear} taxes? / {taxYear} 年，您有没有提前预交过税，或者把去年的退税留着抵 {taxYear} 年的税？
`evt_estimated_payments` · Yes / No / Not sure · Required
> Tip: Payment records: IRS Direct Pay confirmations, IRS online account payment history, or cancelled checks. You will upload them in the Documents step. / 付款记录：国税局 Direct Pay 确认、网上账户付款记录或已兑现支票。您将在「上传文件」步骤上传。

**Q11.12** Do you have last year's tax return? / 您有去年的报税表吗？
`evt_brought_prior_return` · Yes / No · Required

---

## Section 12: Optional Questions (for statistics only) / 选填问题（仅用于统计）

**Page text:**
> These questions are **optional**. Your answers are **not** part of your tax return and are **not** sent to the IRS with your return.
> 以下问题**可以不回答**。您的回答**不属于**报税表，也**不会**和报税表一起寄给国税局。

**Q12.1** How well can you talk with someone in English? / 您用英语和别人聊天的水平怎么样？
`opt_english_speak` · Single choice · Optional
- `very_well` Very well / 很好
- `well` Well / 还可以
- `not_well` Not well / 不太好
- `not_at_all` Not at all / 完全不会
- `prefer_not_to_answer` Prefer not to answer / 不想回答

**Q12.2** How well can you read a newspaper in English? / 您看英文报纸的水平怎么样？
`opt_english_read` · Single choice · Optional
- `very_well` Very well / 很好
- `well` Well / 还可以
- `not_well` Not well / 不太好
- `not_at_all` Not at all / 完全不会
- `prefer_not_to_answer` Prefer not to answer / 不想回答

**Q12.3** Does anyone in your home have a disability? / 您家里有没有人有残疾？
`opt_household_disability` · Single choice · Optional
- `yes` Yes / 有
- `no` No / 没有
- `prefer_not_to_answer` Prefer not to answer / 不想回答

**Q12.4** Are you or your spouse a U.S. military veteran? / 您或您爱人是美国退伍军人吗？
`opt_veteran` · Single choice · Optional
> Not married: Are you a U.S. military veteran? / 您是美国退伍军人吗？
- `yes` Yes / 是
- `no` No / 不是
- `prefer_not_to_answer` Prefer not to answer / 不想回答

**Q12.5** What is your race and/or ethnicity? (Choose all that apply) / 您的种族或族裔是什么？（可以多选）
`opt_race_tp` · Multi-select · Optional
- `american_indian_alaska_native` American Indian or Alaska Native / 美洲原住民或阿拉斯加原住民
- `asian` Asian / 亚裔
- `black_african_american` Black or African American / 黑人或非裔美国人
- `hispanic_latino` Hispanic or Latino / 西班牙裔或拉丁裔
- `middle_eastern_north_african` Middle Eastern or North African / 中东或北非裔
- `native_hawaiian_pacific_islander` Native Hawaiian or Pacific Islander / 夏威夷原住民或太平洋岛民
- `white` White / 白人
- `prefer_not_to_answer` Prefer not to answer / 不想回答
> Note for developers: `prefer_not_to_answer` *(added for online form)*.

> Note for developers: Show the examples from the paper form (e.g., "Chinese, Filipino, Vietnamese…") as small gray text under each option.

**Q12.6** What is your spouse's race and/or ethnicity? (Choose all that apply) / 您爱人的种族或族裔是什么？（可以多选）
`opt_race_sp` · Multi-select · Optional
**Show if** rule `joint_possible`
- `american_indian_alaska_native` American Indian or Alaska Native / 美洲原住民或阿拉斯加原住民
- `asian` Asian / 亚裔
- `black_african_american` Black or African American / 黑人或非裔美国人
- `hispanic_latino` Hispanic or Latino / 西班牙裔或拉丁裔
- `middle_eastern_north_african` Middle Eastern or North African / 中东或北非裔
- `native_hawaiian_pacific_islander` Native Hawaiian or Pacific Islander / 夏威夷原住民或太平洋岛民
- `white` White / 白人
- `prefer_not_to_answer` Prefer not to answer / 不想回答

> Note for developers: **Privacy notice:** Show the full "Privacy Act and Paperwork Reduction Act Notice" from page 4 of the paper form in a collapsible box, titled "How we use your information / 我们如何使用您的信息".

---

## Section 13: Anything Else? / 其他

**Q13.1** Is there anything else you want the volunteer to know? / 还有什么想告诉志愿者的吗？
`additional_notes` · Long text · Optional
> Tip: For example, a form you haven't received yet. / 例如：还没收到的税表。

---

## Section 14: Permission to Share Your Tax Information Next Year (Form 15080) / 同意明年共享您的报税资料

**Page text (plain-language summary):**
> **This page is optional. You will still get tax help if you say No.**
> **此页可选。即使您选"不同意"，我们也照样帮您报税。**
>
> If you say **Yes**: next year you can go to **any** free tax help site that uses TaxSlayer software, and your information from this year will already be filled in. This saves time.
> 如果您同意：明年您去**任何一个**使用 TaxSlayer 软件的免费报税点，今年的资料都会自动填好，可以节省时间。
>
> Information that will be shared: your name, address, birthday, phone, Social Security number, filing status, job, employer, income, deductions, credits, and your dependents' names, SSNs, birthdays, and relationship to you.
> 会共享的资料：您的姓名、地址、生日、电话、社安号码、报税身份、工作、工作单位、收入、减税和补助项目，以及您家属的姓名、社安号码、生日和与您的关系。
>
> [tax years to 2025] This permission lasts until **November 30, {taxYear+2}**.
> [tax years to 2025] 这个同意有效期到 **{taxYear+2} 年 11 月 30 日**。
> [tax years from 2026] This permission lasts until **October 30, {taxYear+2}**.
> [tax years from 2026] 这个同意有效期到 **{taxYear+2} 年 10 月 30 日**。
>
> **Important:** Once shared, federal law may not protect this information from further use.
> **注意：**资料共享出去以后，联邦法律可能无法保护它不被再次使用。
>
> You do **not** need to say Yes for the site helping you this year. This only helps if you go to a **different** site next year.
> 今年帮您报税的地方，**不需要**您同意这一页。只有明年您去**别的**报税点时，这一页才有用。
>
> You have the right to get a signed copy of this form.
> 您有权拿到一份签过名的表格副本。

> Note for developers: Show the full original Form 15080 text in a collapsible box: "Read the full legal text / 阅读完整法律条款".

**Q14.1** Do you agree to let your tax information be shared this way? / 您同意用这种方式共享您的报税资料吗？
`gcf_consent` · Single choice · Optional
- `yes` Yes, I agree / 同意
- `no` No, I do not agree / 不同意

> Tip: If you want the permission to last a shorter time, or share less information, choose **No**. / 如果您想让有效期更短，或者只共享一部分资料，请选**不同意**。

**Q14.2** Type your full name to sign / 请输入您的全名作为签名
`gcf_tp_signature` · Signature · Required
**Show if** `gcf_consent = yes`

**Q14.3** Date / 日期
`gcf_tp_date` · Date · Optional
**Show if** `gcf_consent = yes`
> Note for developers: auto-fill today.

**Q14.4** Spouse: type your full name to sign / 请您爱人输入全名作为签名
`gcf_sp_signature` · Signature · Required
**Show if** `gcf_consent = yes` AND `marital_status = married`
> Tip: You both need to sign. If your spouse can't sign, choose **No, I do not agree** above. / 您和您爱人都要签名。如果您爱人没办法签名，请在上面选**不同意**。

**Q14.5** Spouse date / 您爱人签名的日期
`gcf_sp_date` · Date · Optional
**Show if** `gcf_consent = yes` AND `marital_status = married` AND `gcf_sp_signature` is filled
> Note for developers: auto-fill today.

**Footer text:**
> If you think your tax information was shared or used wrongly, call TIGTA: **1-800-366-4484**, or visit https://www.tigta.gov/reportcrime-misconduct
> 如果您认为您的报税资料被错误共享或使用，请打电话给 TIGTA：**1-800-366-4484**，或访问上面的网址。

---

## Section 15: Virtual VITA Consent (Form 14446) / 虚拟 VITA 纳税人同意书

**Page text (plain-language summary):**
> **Everyone signs this form, whether we prepare your return online or in person.**
> **无论您是线上还是到场报税，每个人都要签这张表。**
>
> Form 14446 is the IRS consent for "virtual" VITA. Parts of your return are handled while you are not sitting with the preparer: we may review your documents, interview you by phone or Zoom, and prepare and check your return without you there. Pages 1 and 2 of the form explain how PCDC handles each step.
> 14446 表是美国国税局的"虚拟 VITA"同意书。有些报税工作会在您不在场时进行：我们可能会看您的文件，通过电话或 Zoom 和您谈，并在您不在场时帮您准备和检查报税表。表格第 1、2 页写了 PCDC 每一步是怎么做的。
>
> Your consent lasts one year from the date you sign.
> 您的同意从签名那天起，一年内有效。
>
> **Note:** these systems are not run by the IRS. If they are hacked or breached, federal law may not protect your information.
> **注意：**这些系统不是国税局运营的。如果被黑客攻击或资料泄露，联邦法律可能保护不了您的信息。
>
> If you believe your information was used improperly, contact TIGTA at **1-800-366-4484** or complaints@tigta.treas.gov.
> 如果您认为您的信息被不当使用，请联系 TIGTA：**1-800-366-4484** 或 complaints@tigta.treas.gov。

**Q15.1** Do you agree to use PCDC's Virtual VITA/TCE process? / 您同意使用此服务处的虚拟 VITA/TCE 流程吗？
`vc_agree` · Multi-select · Required
- `yes` I agree to use PCDC's Virtual VITA/TCE process / 本人同意使用此服务处的虚拟 VITA/TCE 流程

---

## Section 16: Sign Form 14446 / 签署 14446 表

**Page text (plain-language summary):**
> Sign Form 14446 with the details below, as they will appear on the form. If you file a joint return, your spouse signs too.
> 请核对下面会填到表格上的信息，然后签署 14446 表。如果您和您爱人合并申报，您爱人也需要签名。

**Intro text (not married):**
> Sign Form 14446 with the details below, as they will appear on the form.
> 请核对下面会填到表格上的信息，然后签署 14446 表。

**Q16.1** If our site is chosen at random, may an IRS employee review your return for accuracy? / 如果本站点被随机抽中，您同意国税局工作人员检查您的报税表是否准确吗？
`vc_review` · Single choice · Required
- `yes` I consent / 同意
- `no` I do not consent / 不同意
> Tip: The IRS keeps none of your personal information from this review. Saying no doesn't change our service. / 国税局不会保留这次检查中的任何个人信息；选不同意，也不影响我们帮您报税。

**Q16.2** Your signature (type your full name) / 请输入您的全名作为签名
`vc_tp_signature` · Signature · Required

**Q16.3** Date / 日期
`vc_tp_date` · Date · Optional
**Show if** `vc_tp_signature` is filled
> Note for developers: filled with today when the signature is first typed (design D4).

**Q16.4** Spouse's signature (type full name) / 您爱人的签名（输入全名）
`vc_sp_signature` · Signature · Optional
**Show if** rule `joint_possible`
> Tip (show if `marital_status = married`): Leave this empty if you won't file a joint return. / 如果不合并申报，请留空。
> Tip (show if `marital_status = widowed` AND rule `joint_possible`): Type your late spouse's full name. You sign for them because a joint return is possible for {taxYear}. / 请输入您已故爱人的全名。因为 {taxYear} 年还可以合并申报，所以由您替他/她签名。

**Q16.5** Spouse signature date / 您爱人签名的日期
`vc_sp_date` · Date · Optional
**Show if** rule `joint_possible` AND `vc_sp_signature` is filled
> Note for developers: filled with today when the spouse signature is first typed (design D4).

**Q16.6** Spouse's email address / 您爱人的电子邮箱
`vc_sp_email` · Email · Optional
**Show if** `marital_status = married`

---

## Appendix A: Volunteer-Only Fields (NOT shown on public form)

These are on the right side of the paper form, "To be completed by certified volunteer" (Rev. 10-2025) or "Must be completed by certified volunteer" (Rev. 10-2026). Put them in the **volunteer back office**, not the taxpayer form. Tax year 2025 uses Rev. 10-2025; tax year 2026 on uses Rev. 10-2026. Where the two revisions differ, the row says so.

| Paper form area | Volunteer fields |
|---|---|
| Page 1 household table | Qualifying child/relative of any other person; person provided >50% of own support; person had less than $5,200 of income (Rev. 10-2025) or less than $5,300 (Rev. 10-2026); taxpayer provided >50% of support; taxpayer paid >half the cost of maintaining a home |
| Page 2 income | Counts of W-2, 1099-R, SSA-1099, 1099-G, 1099-INT, 1099-DIV, 1099-B, W-2G, 1099-NEC/K; QCD amount; state refund amount; itemized last year; capital loss carryover; alimony amount & excluded; rental expense; Schedule C expenses; other income; notes. Rev. 10-2025 only: 1099-MISC count; other income reported elsewhere. Rev. 10-2026 only: qualified overtime and its count; "Other income" names 1099-MISC |
| Page 3 deductions | 1098 count; standard vs. itemized; 1098-E; child care credit; IRA; educator expense amount; alimony paid with spouse SSN; adjustment to income; notes |
| Page 3 events | Taxable scholarship; 1098-T; education credit; 1099-S; HSA contributions/distributions; 1095-A; 1099-C; 1099-A; disaster relief; credit disallowed year & reason; LITC referral; estimated payments; prior-year refund applied; prior-year return available; notes. Rev. 10-2025 only: Form 5695 Part II; vehicle and VIN. Rev. 10-2026 only: 1098-VLI |

## Appendix B: Field ID Mapping to Paper Form

Tax year 2025 prints on Rev. 10-2025, tax year 2026 on Rev. 10-2026. Where the two revisions differ, the row says so.

| Section | Paper form location |
|---|---|
| 1–4 | Form 13614-C p.1, top (personal info, address, marital status). Rev. 10-2026 labels the phones "Best contact number" (same boxes) |
| 5 | p.1, "Check if you or your spouse were in 2025" (Rev. 10-2025) or "Were you or your spouse in 2026" (Rev. 10-2026) + two-states + claimed by others. Rev. 10-2025 asks "live or work in two or more states" at the top right; Rev. 10-2026 asks "live in two or more states", one row lower |
| 6 | p.1, household member table (taxpayer-answered columns only) |
| 7–8 | p.1, refund/payment, language, Presidential Election Campaign Fund. Rev. 10-2025: refund Direct deposit / Check by mail / Split / Other; balance due Bank account / IRS.gov Direct Pay / Installment agreement / Mail payment. Rev. 10-2026: refund Direct deposit / Split / Other; balance due Bank account / Other + its "specify" box (`payment_method_other`) |
| 9 | p.2, left side (Income). Rev. 10-2026 adds the GIG income follow-up under self-employment (`inc_gig`) |
| 10–11 | p.3, left side (Expenses and Tax Related Events). Rev. 10-2025: energy-efficient home items (`evt_energy`) and "Other (example: purchased a new vehicle)" (`evt_other`). Rev. 10-2026: no energy row; "Purchased a new vehicle" (`evt_other`) |
| 12 | p.4 (Optional Information) |
| 13 | p.5 (Additional Notes) |
| 14 | Form 15080 (Global Carry Forward consent): valid through November 30 (Rev. 10-2025) or October 30 (Rev. 10-2026), two years after the tax year |
