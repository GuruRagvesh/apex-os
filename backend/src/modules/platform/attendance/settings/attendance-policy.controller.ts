import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { AttendancePolicyAdminService } from './attendance-policy-admin.service';
import { PolicyVersionService } from '../policy/policy-version.service';
import {
  PolicyAuthorizationError,
  PolicyImmutableError,
  PolicySelfApprovalError,
  PolicyTransitionError,
} from '../policy/policy-version.types';

/**
 * Attendance policy lifecycle over HTTP.
 *
 * THIN, DELIBERATELY. Authority, field allow-listing and business validation
 * all live in AttendancePolicyAdminService and are asserted there. This layer
 * extracts the caller, hands over, and maps domain errors onto status codes.
 *
 * The guard below is defence in depth, NOT the defence. Every method the
 * service exposes refuses an unauthorised actor on its own, so a future route
 * that forgets a decorator still cannot change the company's policy.
 *
 * WHY THE ERROR MAPPING IS EXPLICIT
 *
 * PolicyVersionService throws typed errors for the things that genuinely go
 * wrong in a lifecycle: a stale draft, a second activation, somebody trying to
 * ACTIVATE a version they created. Left unmapped they surface as 500s, and a
 * 500 tells HR the system is broken when the truth is that somebody else
 * activated first. These are expected outcomes and get status codes saying so.
 */
@ApiTags('Attendance Policy')
@Controller('attendance/settings/policy')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AttendancePolicyController {
  constructor(
    private readonly admin: AttendancePolicyAdminService,
    private readonly policyVersions: PolicyVersionService,
  ) {}

  /**
   * Domain errors as HTTP.
   *
   * A conflict is 409 because the request was well-formed and the world moved.
   * Self-ACTIVATION is 409 rather than 403 because the actor's authority is
   * fine and it is the pairing that is refused -- they may approve this policy,
   * they simply may not be the one who switches it on. Anything unrecognised is
   * rethrown untouched: swallowing an unexpected error into a tidy 400 would
   * hide a real fault behind a validation message.
   */
  private rethrow(err: any): never {
    if (err instanceof PolicyTransitionError) {
      throw new ConflictException(err.message);
    }
    if (err instanceof PolicyImmutableError) {
      throw new ConflictException(err.message);
    }
    // NAMED FOR APPROVAL, ENFORCED ON ACTIVATION. The class name is
    // PolicyVersionService's and is left alone; what it actually guards is a
    // creator activating their own version. The message says what the rule is,
    // because a screen repeating the class name would promise a two-person
    // approval safeguard this system does not have.
    if (err instanceof PolicySelfApprovalError) {
      throw new ConflictException(
        'This version must be activated by a different administrator.',
      );
    }
    if (err instanceof PolicyAuthorizationError) {
      // Activation is narrower than the rest of the lifecycle: HR may write and
      // approve a policy, and only an administrator may switch it on.
      throw new ConflictException(err.message);
    }
    if (typeof err?.message === 'string' && /not found/i.test(err.message)) {
      throw new NotFoundException(err.message);
    }
    throw err;
  }

  // ── Reads ─────────────────────────────────────────────────────────────────

  @Get('current')
  @ApiOperation({ summary: 'The policy in force, with its resolved presence source' })
  async current(@CurrentUser() user: any, @Query('businessDate') businessDate?: string) {
    this.admin.assertMayAdministerPolicy(user);
    const date = businessDate ?? new Date().toISOString().slice(0, 10);
    // Resolved ON a business date, never "the current row": a historical day
    // must keep being explained by the policy that governed it.
    const policy = await this.policyVersions.resolvePolicyOn('ATTENDANCE_POLICY', date);
    const shift = await this.policyVersions.resolvePolicyOn('SHIFT_POLICY', date);
    return {
      ...this.admin.describePolicy(policy, (shift as any)?.minimumWorkingMinutes ?? null),
      // Server-decided. The screen renders this rather than re-deriving who may
      // activate what.
      actions: this.admin.capabilitiesFor(user, policy),
    };
  }

  @Get('versions')
  @ApiOperation({ summary: 'Policy history' })
  async versions(@CurrentUser() user: any) {
    this.admin.assertMayAdministerPolicy(user);
    const rows = await this.policyVersions.listVersions('ATTENDANCE_POLICY');
    // Facts only. Internal provenance (fingerprints, superseded pointers) is
    // not something an HR history screen should carry.
    return (rows as any[]).map((r) => ({
      ...this.policyVersions.facts('ATTENDANCE_POLICY', r),
      actions: this.admin.capabilitiesFor(user, r),
    }));
  }

  @Get('preview')
  @ApiOperation({ summary: 'What changes between two versions, in words' })
  async preview(
    @CurrentUser() user: any,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    try {
      return { changes: await this.admin.preview(user, from, to) };
    } catch (err) {
      this.rethrow(err);
    }
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  @Post('drafts')
  @ApiOperation({ summary: 'Create a new draft version from an existing one' })
  async createDraft(@CurrentUser() user: any, @Body() body: any) {
    try {
      return await this.admin.createDraft(user, body ?? {});
    } catch (err) {
      this.rethrow(err);
    }
  }

  @Patch('drafts/:id')
  @ApiOperation({ summary: 'Edit a draft. Only DRAFT may be edited.' })
  async updateDraft(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    try {
      return await this.admin.updateDraft(user, id, body ?? {});
    } catch (err) {
      this.rethrow(err);
    }
  }

  @Post('drafts/:id/approve')
  @ApiOperation({ summary: 'Approve a draft' })
  async approve(@CurrentUser() user: any, @Param('id') id: string) {
    try {
      return await this.admin.approveDraft(user, id);
    } catch (err) {
      this.rethrow(err);
    }
  }

  /**
   * Activation. Narrower than approval, and not by this controller's choosing.
   *
   * PolicyVersionService restricts it to ADMIN or SUPER_ADMIN and refuses the
   * draft's own creator. Both refusals arrive here as 409 with a sentence the
   * screen can show, because neither is a technical failure -- one needs a
   * different person, the other needs a different role.
   */
  @Post('drafts/:id/activate')
  @ApiOperation({ summary: 'Activate an approved version (administrators only)' })
  async activate(@CurrentUser() user: any, @Param('id') id: string) {
    try {
      return await this.admin.activateDraft(user, id);
    } catch (err) {
      this.rethrow(err);
    }
  }
}
