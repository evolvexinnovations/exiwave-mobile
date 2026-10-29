package com.exiwave.circles.verification;

import com.exiwave.circles.verification.VerificationPolicy.Sector;
import com.exiwave.circles.verification.WorkEmailPolicy.Problem;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class WorkEmailPolicyTest {
    @Test
    void personalMailboxesNeverVerify() {
        for (String e : new String[]{"ravi@gmail.com", "Ravi@GMAIL.com", "x@yahoo.co.in", "x@outlook.in", "x@hotmail.fr", "x@icloud.com",
                "x@proton.me", "x@rediffmail.com", "x@live.co.uk", "x@mailinator.com", "x@yopmail.com"})
            assertThat(WorkEmailPolicy.check(e, Sector.BUSINESS)).as(e).contains(Problem.PERSONAL_MAILBOX);
    }

    @Test
    void businessAndJobsAcceptOrganizationDomains() {
        assertThat(WorkEmailPolicy.check("hr@acme.co.in", Sector.JOBS)).isEmpty();
        assertThat(WorkEmailPolicy.check("owner@chai-point.com", Sector.BUSINESS)).isEmpty();
        assertThat(WorkEmailPolicy.check("not-an-email", Sector.BUSINESS)).contains(Problem.INVALID);
        assertThat(WorkEmailPolicy.check("a@b", Sector.BUSINESS)).contains(Problem.INVALID);
    }

    @Test
    void governmentNeedsAGovernmentDomain() {
        assertThat(WorkEmailPolicy.check("officer@telangana.gov.in", Sector.GOVERNMENT)).isEmpty();
        assertThat(WorkEmailPolicy.check("pro@nic.in", Sector.GOVERNMENT)).isEmpty();
        assertThat(WorkEmailPolicy.check("x@agency.gov", Sector.GOVERNMENT)).isEmpty();
        assertThat(WorkEmailPolicy.check("x@cabinetoffice.gov.uk", Sector.GOVERNMENT)).isEmpty();
        assertThat(WorkEmailPolicy.check("x@acme.co.in", Sector.GOVERNMENT)).contains(Problem.NOT_GOVERNMENT);
        assertThat(WorkEmailPolicy.check("x@government-jobs.com", Sector.GOVERNMENT)).contains(Problem.NOT_GOVERNMENT);
    }

    @Test
    void educationNeedsAnAcademicDomain() {
        assertThat(WorkEmailPolicy.check("dean@iitb.ac.in", Sector.EDUCATION)).isEmpty();
        assertThat(WorkEmailPolicy.check("x@stanford.edu", Sector.EDUCATION)).isEmpty();
        assertThat(WorkEmailPolicy.check("x@school.edu.in", Sector.EDUCATION)).isEmpty();
        assertThat(WorkEmailPolicy.check("x@ox.ac.uk", Sector.EDUCATION)).isEmpty();
        assertThat(WorkEmailPolicy.check("x@coaching-centre.com", Sector.EDUCATION)).contains(Problem.NOT_EDUCATION);
        assertThat(WorkEmailPolicy.check("x@educationhub.in", Sector.EDUCATION)).contains(Problem.NOT_EDUCATION);
    }

    @Test
    void masksTheAddress() {
        assertThat(WorkEmailPolicy.mask("ravi@acme.co.in")).isEqualTo("r***@acme.co.in");
    }
}
