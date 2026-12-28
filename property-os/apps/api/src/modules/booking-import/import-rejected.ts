import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
} from '@nestjs/common';
import { Response } from 'express';
import { ImportReport } from './import-row';

export class ImportRejected extends BadRequestException {
  constructor(
    message: string,
    readonly report: ImportReport,
  ) {
    super(message);
  }
}

/** The app-wide filter keeps only the message; here the rows have to reach the screen too. */
@Catch(ImportRejected)
export class ImportRejectedFilter implements ExceptionFilter {
  catch(rejected: ImportRejected, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(400)
      .json({
        success: false,
        error: { code: 'IMPORT_HAS_ERRORS', message: rejected.message },
        data: rejected.report,
      });
  }
}
