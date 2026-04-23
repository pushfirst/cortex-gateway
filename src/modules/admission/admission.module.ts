import { Module } from "@nestjs/common";
import { ADMISSION_CONTROLLER } from "../../common/tokens";
import { DefaultAdmissionController } from "./default-admission.controller";

@Module({
  providers: [DefaultAdmissionController, { provide: ADMISSION_CONTROLLER, useExisting: DefaultAdmissionController }],
  exports: [ADMISSION_CONTROLLER]
})
export class AdmissionModule {}
