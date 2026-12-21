# 9. Testing & Acceptance Criteria

## Engineer.PU --- Authentication (AuthN) & Authorization (AuthZ)

**Document type:** Implementation Plan\
**Project:** Engineer.PU CMMS\
**Scope:** Authentication, Authorization, Session Security, Data Scope,
and Auditability\
**Target:** Pre-production verification and release acceptance

------------------------------------------------------------------------

## 9.0 Objective and testing principles

This section defines the implementation plan, test scenarios, evidence,
and release gates required before the Engineer.PU AuthN/AuthZ foundation
can be declared complete.

Testing must verify both:

-   **Authentication (AuthN):** the identity is valid, the account is
    eligible to sign in, and the session is valid.
-   **Authorization (AuthZ):** the authenticated user is permitted to
    perform the requested action on the specific resource within the
    user's assigned scope.

### Mandatory principles

1.  Authorization must be enforced on the server for every protected
    operation.
2.  Frontend menu visibility is not an authorization control.
3.  Scope must be derived from trusted server-side identity and database
    relationships, never from client-supplied role or scope values.
4.  Tests must cover positive, negative, boundary, and abuse cases.
5.  Security tests must include all five primary roles: `ADMIN`,
    `CHIEF`, `BUILDING_MANAGER`, `SUPERVISOR`, and `TECHNICIAN`.
6.  Tests must use isolated test data and must not modify production
    data.
7.  A test is not considered passed without reproducible evidence.

### Recommended test layers

  -----------------------------------------------------------------------
  Layer                   Purpose                 Examples
  ----------------------- ----------------------- -----------------------
  Unit tests              Verify individual       Password verification,
                          security functions      permission evaluation,
                                                  scope resolver

  Integration tests       Verify service and      Login, session
                          database behavior       revocation, scoped
                                                  Prisma queries

  API / Server Action     Verify protected entry  Missing permission,
  tests                   points                  forged `building_id`,
                                                  unauthorized status
                                                  transition

  End-to-end tests        Verify complete user    Login, MFA, logout,
                          journeys                role-specific access

  Security tests          Verify resistance to    Brute force, IDOR,
                          common attack paths     privilege escalation,
                                                  session replay

  Regression tests        Protect existing        Asset listing, asset
                          functionality           import, existing
                                                  migrations
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 9.1 Authentication test

### 9.1.1 Authentication test cases

  -----------------------------------------------------------------------
  ID                Test case         Expected result   Priority
  ----------------- ----------------- ----------------- -----------------
  AUTHN-T01         Login dengan      Login berhasil    P0
                    credential benar  dan session valid 
                                      dibuat            

  AUTHN-T02         Password salah    Login ditolak     P0
                                      dengan pesan      
                                      generik           

  AUTHN-T03         User inactive     Login ditolak dan P0
                                      tidak ada session 
                                      aktif baru        

  AUTHN-T04         User locked       Login ditolak dan P0
                                      event keamanan    
                                      tercatat          

  AUTHN-T05         Session expired   Request           P0
                                      berikutnya        
                                      ditolak dan user  
                                      harus login       
                                      kembali           

  AUTHN-T06         Session revoked   Akses langsung    P0
                                      ditolak meskipun  
                                      cookie lama masih 
                                      dikirim           

  AUTHN-T07         Brute-force       Rate limit /      P0
                    attempt           progressive delay 
                                      aktif dan         
                                      percobaan         
                                      tercatat          

  AUTHN-T08         Password reset    Penggunaan kedua  P0
                    token digunakan   ditolak           
                    dua kali                            

  AUTHN-T09         MFA salah         Autentikasi tidak P0
                                      diselesaikan dan  
                                      session           
                                      terotorisasi      
                                      tidak dibuat      

  AUTHN-T10         Logout            Session dicabut   P0
                                      dan tidak dapat   
                                      digunakan kembali 

  AUTHN-T11         Token reset       Reset password    P1
                    kedaluwarsa       ditolak           

  AUTHN-T12         Password baru     Password lama     P1
                    berhasil diubah   tidak berlaku dan 
                                      session lain      
                                      dicabut sesuai    
                                      kebijakan         

  AUTHN-T13         Cookie session    Cookie            P0
                    diperiksa         menggunakan       
                                      konfigurasi       
                                      Secure, HttpOnly, 
                                      dan SameSite yang 
                                      sesuai            

  AUTHN-T14         Session idle      Session tidak     P0
                    timeout tercapai  lagi dapat        
                                      digunakan         

  AUTHN-T15         Session melewati  Session tidak     P0
                    absolute timeout  lagi dapat        
                                      digunakan         

  AUTHN-T16         Recovery code MFA Kode valid hanya  P1
                    digunakan         dapat digunakan   
                                      satu kali         

  AUTHN-T17         Identifier akun   Respons tidak     P1
                    tidak terdaftar   membocorkan       
                                      apakah akun       
                                      terdaftar         

  AUTHN-T18         Login dari        Kebijakan         P1
                    beberapa          concurrent        
                    perangkat         session           
                                      diterapkan secara 
                                      konsisten         

  AUTHN-T19         Admin mencabut    Semua session     P0
                    seluruh session   user tersebut     
                    user              ditolak pada      
                                      request           
                                      berikutnya        

  AUTHN-T20         Password hash     Tidak ditemukan   P0
                    diperiksa di      password          
                    database          plaintext atau    
                                      secret yang tidak 
                                      terenkripsi       
  -----------------------------------------------------------------------

### 9.1.2 Implementation plan --- Authentication

#### Step 1: Prepare test fixtures

Buat fixture user khusus untuk automated testing:

-   `authn.active@example.test` --- user aktif.
-   `authn.inactive@example.test` --- user nonaktif.
-   `authn.locked@example.test` --- user terkunci.
-   `authn.mfa@example.test` --- user dengan MFA aktif.
-   `authn.reset@example.test` --- user untuk pengujian reset password.

Gunakan password dummy yang hanya tersedia di environment test. Jangan
menggunakan credential production.

#### Step 2: Implement unit tests

Uji fungsi berikut secara terpisah:

-   Password hashing dan verification.
-   Account status validation.
-   Session token generation dan hashing.
-   Session expiration validation.
-   Reset token generation, expiration, dan single-use validation.
-   MFA TOTP verification.
-   Recovery code validation.
-   Login rate-limit policy.

Pastikan token dibuat menggunakan cryptographically secure random
generator. Bandingkan hash dengan mekanisme yang sesuai dan jangan
menyimpan token mentah di database.

#### Step 3: Implement integration tests

Uji alur yang melibatkan PostgreSQL dan Prisma:

1.  Login berhasil membuat session.
2.  Password salah tidak membuat session.
3.  User inactive atau locked tidak memperoleh session.
4.  Session expired atau revoked ditolak.
5.  Reset token hanya dapat digunakan sekali.
6.  Logout mencabut session di database.
7.  Perubahan password menjalankan kebijakan pencabutan session.
8.  Pencabutan seluruh session berlaku pada request berikutnya.

Gunakan database test terpisah dan jalankan migration pada database
tersebut sebelum test.

#### Step 4: Implement API and end-to-end tests

Verifikasi alur lengkap:

-   Login dengan credential valid.
-   Login dengan password salah.
-   Login yang membutuhkan MFA.
-   Logout.
-   Forgot password dan reset password.
-   Session timeout.
-   Admin melakukan session revocation.

Periksa juga bahwa respons API tidak pernah mengembalikan password hash,
session token mentah, MFA secret, atau recovery code.

#### Step 5: Capture evidence

Simpan bukti pengujian berupa:

-   Test report.
-   Test run ID atau CI build ID.
-   Status setiap test.
-   Log event keamanan yang relevan.
-   Bukti bahwa session ditolak setelah revoked/expired.
-   Hasil pemeriksaan cookie dan response payload.

Jangan menyimpan password, token, MFA secret, atau data sensitif lain di
screenshot maupun log.

------------------------------------------------------------------------

## 9.2 Authorization test

### 9.2.1 Authorization test cases

  -----------------------------------------------------------------------
  ID                Test case         Expected result   Priority
  ----------------- ----------------- ----------------- -----------------
  AUTHZ-T01         Supervisor Gedung Ditolak: HTTP 403 P0
                    A mengakses aset  atau respons 404  
                    Gedung B          sesuai kebijakan  
                                      resource          
                                      disclosure        

  AUTHZ-T02         Petugas mengakses Ditolak           P0
                    WO milik petugas                    
                    lain                                

  AUTHZ-T03         Admin mencoba     Ditolak           P0
                    approve WO                          
                    operasional                         

  AUTHZ-T04         Creator mencoba   Ditolak           P0
                    approve                             
                    transaksinya                        
                    sendiri                             

  AUTHZ-T05         Petugas mencoba   Ditolak           P0
                    close WO                            

  AUTHZ-T06         Supervisor close  Diizinkan         P0
                    WO normal yang                      
                    telah                               
                    diverifikasi dan                    
                    berada dalam                        
                    scope                               

  AUTHZ-T07         User mencoba      Ditolak           P0
                    mengubah role                       
                    sendiri                             

  AUTHZ-T08         User mengakses    Ditolak           P0
                    API tanpa                           
                    permission                          

  AUTHZ-T09         User mengubah     Ditolak jika      P0
                    `building_id`     building tidak    
                    pada request      termasuk scope;   
                                      server tidak      
                                      mempercayai nilai 
                                      client sebagai    
                                      scope             

  AUTHZ-T10         WO closed diubah  Ditolak           P0
                    tanpa alasan dan                    
                    otorisasi koreksi                   

  AUTHZ-T11         Permission        Akses berikutnya  P0
                    dicabut saat      ditolak setelah   
                    session aktif     perubahan berlaku 

  AUTHZ-T12         Building Manager  Ditolak           P0
                    mengakses gedung                    
                    yang tidak                          
                    ditugaskan                          

  AUTHZ-T13         Supervisor dengan Ditolak           P0
                    family                              
                    restriction                         
                    mengakses family                    
                    yang tidak                          
                    diizinkan                           

  AUTHZ-T14         Supervisor tanpa  Diizinkan sesuai  P1
                    family            kebijakan         
                    restriction       building-wide     
                    mengakses family  Supervisor        
                    lain dalam gedung                   
                    yang ditugaskan                     

  AUTHZ-T15         Petugas mengubah  Ditolak           P0
                    ID WO pada                          
                    URL/API untuk                       
                    mengakses WO lain                   

  AUTHZ-T16         User mengirim     Nilai client      P0
                    role `ADMIN`      diabaikan;        
                    melalui request   authorization     
                    body              memakai role dari 
                                      sumber tepercaya  

  AUTHZ-T17         User mengirim     Nilai client      P0
                    daftar            diabaikan; scope  
                    `buildingIds`     dihitung dari     
                    palsu             database          

  AUTHZ-T18         User tanpa        Ditolak           P0
                    permission export                   
                    memanggil                           
                    endpoint export                     
                    langsung                            

  AUTHZ-T19         User mencoba      Ditolak           P0
                    mengakses data                      
                    melalui Server                      
                    Action tanpa                        
                    permission                          

  AUTHZ-T20         User mencoba      Ditolak           P0
                    mengakses data                      
                    melalui Route                       
                    Handler tanpa                       
                    permission                          

  AUTHZ-T21         User mencoba      Ditolak           P0
                    mengubah                            
                    assignment WO                       
                    yang bukan                          
                    kewenangannya                       

  AUTHZ-T22         User mencoba      Ditolak atau      P1
                    menghapus master  dinonaktifkan     
                    data yang masih   sesuai kebijakan  
                    direferensikan    referential       
                                      integrity         

  AUTHZ-T23         Request tidak     Ditolak secara    P0
                    memiliki          default           
                    authorization                       
                    context yang                        
                    valid                               

  AUTHZ-T24         User dengan scope Diizinkan hanya   P0
                    beberapa gedung   untuk gedung yang 
                    mengakses         terdaftar         
                    masing-masing                       
                    gedung yang                         
                    ditugaskan                          

  AUTHZ-T25         Building Manager  Ditolak           P0
                    menyetujui                          
                    transaksi gedung                    
                    lain                                
  -----------------------------------------------------------------------

### 9.2.2 Implementation plan --- Authorization

#### Step 1: Prepare role and scope fixtures

Buat dataset pengujian dengan minimal:

**Buildings** - Building A. - Building B. - Building C.

**Users** - ADMIN. - CHIEF. - BUILDING_MANAGER_A. -
BUILDING_MANAGER_B. - SUPERVISOR_A. - SUPERVISOR_B. - TECHNICIAN_A1. -
TECHNICIAN_A2. - TECHNICIAN_B1.

**Scope assignments** - BUILDING_MANAGER_A → Building A. -
BUILDING_MANAGER_B → Building B. - SUPERVISOR_A → Building A. -
SUPERVISOR_B → Building B. - TECHNICIAN_A1 → Building A. - TECHNICIAN_A2
→ Building A. - TECHNICIAN_B1 → Building B.

Jika equipment-family restriction digunakan, siapkan minimal dua family
berbeda dan mapping user yang berbeda.

**Work orders** - WO-A1 → Building A, assigned to TECHNICIAN_A1. - WO-A2
→ Building A, assigned to TECHNICIAN_A2. - WO-B1 → Building B, assigned
to TECHNICIAN_B1. - WO-CREATOR → dibuat oleh user yang juga akan diuji
sebagai approver.

#### Step 2: Implement authorization unit tests

Uji fungsi terpusat:

-   `hasPermission()`
-   `requirePermission()`
-   `resolveAuthorizationContext()`
-   `canAccessBuilding()`
-   `canAccessAsset()`
-   `canAccessWorkOrder()`
-   `canApproveTransaction()`
-   `canTransitionWorkOrderStatus()`

Nama fungsi di atas adalah kontrak konseptual. Sesuaikan dengan
implementasi aktual.

Pastikan fungsi: - Menggunakan identitas user yang telah diverifikasi. -
Menggunakan role dan permission dari sumber tepercaya. - Memeriksa
building scope. - Memeriksa family restriction jika dikonfigurasi. -
Memeriksa ownership dan assignment. - Mengembalikan keputusan deny jika
konteks tidak lengkap atau tidak valid.

#### Step 3: Implement integration tests for data scope

Uji Prisma query untuk setiap resource yang memiliki scope:

-   Assets.
-   Maintenance schedules.
-   Work requests.
-   Work orders.
-   Inventory balances.
-   Reports.
-   User management.

Pastikan: - Query selalu menggunakan scope yang sesuai. - Filter tidak
dapat dilewati dengan mengubah query parameter. - Detail resource tidak
dapat diakses hanya dengan menebak ID. - Relasi antar-resource tidak
membuka akses lintas gedung. - Aset dengan `room_id = null` tetap muncul
pada scope gedung/lantai yang sesuai. - `building_id`, `floor_id`, dan
`room_id` divalidasi konsistensinya.

#### Step 4: Implement workflow authorization tests

Uji aturan bisnis yang memengaruhi hak akses:

-   Creator tidak dapat approve transaksi sendiri.
-   ADMIN tidak dapat approve WO operasional.
-   TECHNICIAN tidak dapat verify atau close WO.
-   SUPERVISOR hanya dapat close WO normal yang telah diverifikasi dan
    berada dalam scope.
-   BUILDING_MANAGER hanya dapat approve transaksi pada gedung yang
    ditugaskan.
-   Koreksi WO closed memerlukan permission khusus, alasan, dan audit
    log.
-   Approval bertingkat mengikuti konfigurasi nilai dan risiko.

Jangan menganggap permission `approve` saja cukup. Policy harus
memeriksa resource, creator, building, nilai, risiko, dan status
workflow.

#### Step 5: Test permission revocation

Skenario:

1.  Login sebagai user dengan permission tertentu.
2.  Pastikan operasi yang diizinkan berhasil.
3.  Cabut permission atau ubah role/scope user melalui mekanisme
    administrasi.
4.  Gunakan session yang sama untuk mengulang operasi.
5.  Pastikan operasi berikutnya ditolak.

Authorization harus membaca state terbaru atau menggunakan mekanisme
invalidasi cache yang menjamin perubahan akses berlaku sesuai target
keamanan. Jangan mengandalkan permission lama yang tersimpan permanen
dalam JWT atau client state.

#### Step 6: Test direct endpoint access

Jalankan pengujian langsung terhadap:

-   Route Handlers.
-   Server Actions.
-   API endpoints.
-   Export endpoints.
-   File attachment access.
-   Detail resource endpoints.

Uji tanpa membuka UI dan tanpa mengandalkan sidebar. Semua akses harus
tetap ditolak ketika permission atau scope tidak terpenuhi.

------------------------------------------------------------------------

## 9.3 Security acceptance criteria

### 9.3.1 Production acceptance targets

  ----------------------------------------------------------------------------
  ID                Acceptance        Required evidence      Release gate
                    criterion                                
  ----------------- ----------------- ---------------------- -----------------
  SEC-AC01          100% protected    Endpoint inventory dan Mandatory
                    API memiliki      test report            
                    authentication                           
                    dan authorization                        
                    check                                    

  SEC-AC02          100% query data   Query review dan       Mandatory
                    sensitif          integration tests      
                    menerapkan scope                         
                    yang sesuai                              

  SEC-AC03          Tidak ada akses   Cross-building         Mandatory
                    lintas gedung     isolation tests        
                    tanpa otorisasi                          

  SEC-AC04          Tidak ada         Negative authorization Mandatory
                    privilege         tests                  
                    escalation                               
                    melalui API                              

  SEC-AC05          Tidak ada         Separation-of-duties   Mandatory
                    approval oleh     tests                  
                    creator sendiri                          

  SEC-AC06          Tidak ada         Database inspection    Mandatory
                    password          dan code review        
                    plaintext                                

  SEC-AC07          Session dapat     Session revocation     Mandatory
                    dicabut dan       tests                  
                    pencabutan                               
                    berlaku                                  

  SEC-AC08          Semua perubahan   Audit integration      Mandatory
                    akses tercatat di tests                  
                    audit log                                

  SEC-AC09          Test untuk        Role/scope coverage    Mandatory
                    seluruh role dan  report                 
                    scope lulus                              

  SEC-AC10          Tidak ada         Security review dan    Mandatory
                    unresolved        vulnerability report   
                    critical/high                            
                    security finding                         
  ----------------------------------------------------------------------------

### 9.3.2 Additional security checks

Sebelum production, verifikasi juga:

-   Cookie session menggunakan `HttpOnly`, `Secure` pada production, dan
    `SameSite` yang sesuai.
-   Token session dan reset password disimpan dalam bentuk hash.
-   MFA secret dienkripsi saat disimpan.
-   Rate limiting berlaku pada endpoint autentikasi.
-   Error response tidak membocorkan informasi credential atau resource
    sensitif.
-   Log tidak berisi password, token mentah, MFA secret, atau recovery
    code.
-   State-changing request dilindungi dari CSRF sesuai mekanisme
    aplikasi.
-   Audit log tidak dapat diubah oleh user aplikasi biasa.
-   Database migration dan seed dapat dijalankan pada environment
    bersih.
-   Existing Asset Management dan asset import tetap berfungsi.

### 9.3.3 Coverage requirements

Minimum coverage yang disarankan:

  -----------------------------------------------------------------------
  Area                                Target
  ----------------------------------- -----------------------------------
  Critical authentication paths       100% skenario kritis diuji

  Critical authorization policies     100% policy kritis diuji

  Role coverage                       Semua 5 role

  Building scope coverage             Allowed dan denied untuk setiap
                                      pola scope

  Ownership coverage                  Owner, non-owner, dan unassigned

  Workflow coverage                   Allowed dan denied status
                                      transitions

  Protected endpoint inventory        100% endpoint terklasifikasi dan
                                      diuji
  -----------------------------------------------------------------------

Code coverage persentase saja tidak cukup untuk membuktikan keamanan.
Acceptance harus didasarkan pada skenario keamanan dan hasil pengujian
yang dapat direproduksi.

------------------------------------------------------------------------

## 9.4 Test execution strategy

### Phase 1 --- Test environment preparation

1.  Siapkan PostgreSQL test database terpisah.
2.  Gunakan environment variables khusus testing.
3.  Jalankan seluruh migration pada database test.
4.  Jalankan seed untuk roles, permissions, buildings, dan test users.
5.  Pastikan fixture dapat dibuat ulang secara konsisten.
6.  Pastikan test tidak menggunakan data production.

**Exit criteria:** Environment test dapat dibangun dari kondisi kosong
secara otomatis.

### Phase 2 --- Authentication test execution

1.  Jalankan unit tests untuk password dan token.
2.  Jalankan integration tests untuk login dan session.
3.  Jalankan MFA tests.
4.  Jalankan password reset tests.
5.  Jalankan rate-limit tests.
6.  Jalankan logout dan session revocation tests.

**Exit criteria:** Seluruh test P0 Authentication lulus.

### Phase 3 --- Authorization test execution

1.  Jalankan unit tests permission engine.
2.  Jalankan tests untuk seluruh role.
3.  Jalankan building scope tests.
4.  Jalankan family scope tests.
5.  Jalankan ownership tests.
6.  Jalankan approval dan separation-of-duties tests.
7.  Jalankan direct API dan Server Action tests.
8.  Jalankan permission revocation tests.

**Exit criteria:** Seluruh test P0 Authorization lulus dan tidak
ditemukan akses lintas scope.

### Phase 4 --- Security and regression testing

1.  Uji IDOR dan manipulasi resource ID.
2.  Uji manipulasi role dan building scope.
3.  Uji brute-force dan rate limiting.
4.  Uji session replay setelah logout/revocation.
5.  Uji CSRF protection sesuai arsitektur.
6.  Uji akses file attachment.
7.  Jalankan regression tests untuk Asset Management.
8.  Verifikasi asset import script dan database migration.

**Exit criteria:** Tidak ada unresolved critical/high security finding
dan tidak ada regression kritis.

### Phase 5 --- Release acceptance

1.  Review seluruh test report.
2.  Review endpoint inventory.
3.  Review hasil database scope verification.
4.  Review audit log evidence.
5.  Review konfigurasi production.
6.  Dapatkan persetujuan engineering owner dan security reviewer.

**Exit criteria:** Semua mandatory release gates terpenuhi.

------------------------------------------------------------------------

## 9.5 Test automation and CI/CD integration

Integrasikan pengujian ke pipeline CI/CD.

Recommended pipeline:

``` text
CODE PUSH / PULL REQUEST
        |
        v
INSTALL DEPENDENCIES
        |
        v
STATIC TYPE CHECK
        |
        v
LINT
        |
        v
DATABASE MIGRATION TEST
        |
        v
UNIT TESTS
        |
        v
INTEGRATION TESTS
        |
        v
AUTHN TESTS
        |
        v
AUTHZ TESTS
        |
        v
SECURITY TESTS
        |
        v
REGRESSION TESTS
        |
        v
TEST REPORT
        |
        v
RELEASE GATE
```

Pipeline must fail when: - A P0 test fails. - A protected endpoint has
no authorization test or documented exception. - A critical scope
isolation test fails. - A migration fails. - A critical or high security
finding remains unresolved.

Recommended test tooling may include: - Vitest or Jest for unit and
integration tests. - Playwright for end-to-end tests. - PostgreSQL test
database for integration testing. - Existing project-compatible static
analysis and dependency scanning tools.

Select tools only after inspecting the current package configuration.
Avoid introducing duplicate testing frameworks without justification.

------------------------------------------------------------------------

## 9.6 Test evidence and reporting template

Every test execution must produce a report containing:

  Field              Description
  ------------------ -------------------------------------------
  Test ID            Unique test identifier
  Test name          Scenario being tested
  Test type          Unit / Integration / API / E2E / Security
  Role               Role used in the scenario
  Scope              Building/family/ownership context
  Preconditions      Required test data and state
  Execution steps    Reproducible test steps
  Expected result    Expected system behavior
  Actual result      Observed behavior
  Status             PASS / FAIL / BLOCKED / NOT RUN
  Evidence           CI run, sanitized log, or test artifact
  Defect reference   Issue ID if failed
  Tester             Person or CI identity
  Execution date     Test execution timestamp

### Test summary template

  Category                Total   Passed   Failed   Blocked   Not Run
  --------------------- ------- -------- -------- --------- ---------
  Authentication            TBD      TBD      TBD       TBD       TBD
  Authorization             TBD      TBD      TBD       TBD       TBD
  Security acceptance       TBD      TBD      TBD       TBD       TBD
  Regression                TBD      TBD      TBD       TBD       TBD

Do not fill test results with assumed PASS values. Populate them only
after actual execution.

------------------------------------------------------------------------

## 9.7 Definition of Done

AuthN/AuthZ may be declared complete only when all conditions below are
satisfied:

-   [ ] Login and logout work securely.
-   [ ] Passwords use Argon2id or an approved equivalent.
-   [ ] Session expiration and revocation work.
-   [ ] MFA is enforced for privileged roles according to policy.
-   [ ] Password reset tokens are single-use and expire.
-   [ ] All five primary roles are covered by automated tests.
-   [ ] Centralized permissions are enforced on the backend.
-   [ ] Building scope is applied to all relevant sensitive queries.
-   [ ] Equipment-family restrictions work when configured.
-   [ ] Technicians can only access assigned work orders.
-   [ ] Creator self-approval is prevented.
-   [ ] ADMIN cannot approve operational work orders.
-   [ ] ADMIN cannot increase their own role.
-   [ ] Closed work orders are protected from unauthorized modification.
-   [ ] Permission and scope changes take effect on subsequent
    authorization decisions.
-   [ ] Audit logs capture required security and access changes.
-   [ ] All mandatory P0 tests pass.
-   [ ] No unresolved critical/high security findings remain.
-   [ ] Existing asset functionality and import process pass regression
    tests.
-   [ ] Test evidence and release approval are documented.

------------------------------------------------------------------------

## 9.8 Final release decision

Use the following release decision:

**PASS --- READY FOR PRODUCTION**

All mandatory acceptance criteria pass, all P0 tests pass, no unresolved
critical/high security findings remain, and required evidence is
available.

**BLOCKED --- NOT READY FOR PRODUCTION**

One or more mandatory tests are blocked, evidence is missing, or a
required security control has not been verified.

**FAIL --- NOT READY FOR PRODUCTION**

Any P0 test fails, unauthorized access is possible, sensitive
credentials are exposed, or a critical/high security vulnerability
remains unresolved.

A failed or blocked release gate must have an assigned owner, defect
reference, remediation plan, and retest evidence before approval.

------------------------------------------------------------------------

**End of Section 9 --- Testing & Acceptance Criteria**

Document scope: Engineer.PU Authentication and Authorization Foundation.
